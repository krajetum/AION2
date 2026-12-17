//! Replays a packet recording (Settings > Diagnostics) through the meter, as the app would have read it:
//! `cargo run -p aion2-meter --example replay -- <recording.txt>`. Prints the arena match, gathers, kills and
//! deaths whenever they change. Only `F` lines are fed (`E` lines are already inside them).
//! `--map <id>`: the recording started on that map (its load came before); `--leave`: then a map load to the
//! open world (1110) after the last frame, so a match still on ends as when the player leaves it.
//! `--fights`: also each boss fight as it ends (target changed or its time went back) and the one still on at the end:
//! every row's DPS, hits, crit rate, deaths with their times, damage taken (the DPS Log's advanced stats).
//! A boss is known from its spawn: a recording started after it shows no boss fight (`--target mostDamage` shows the fight, without those totals).
//! `--positions`: also the map id as it changes and your position, one every 2 s at most (for fitting a map's picture).
//! `--target <mode>`: the meter's target mode (bossTargets, mostDamage, lastHitByMe, …).
use std::io::BufRead;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let path = args.iter().find(|a| !a.starts_with("--") && a.parse::<i32>().is_err()).cloned().expect("usage: replay <recording.txt> [--map <id>] [--leave]");
    let start_map = args.iter().position(|a| a == "--map").and_then(|i| args.get(i + 1)?.parse::<i32>().ok());
    let leave = args.iter().any(|a| a == "--leave");
    let fights = args.iter().any(|a| a == "--fights");
    let track = args.iter().any(|a| a == "--positions");
    let (mut last_map, mut last_pos_ms) = (None::<i32>, 0i64);
    let mut last_fight: Option<(i64, aion2_meter::snapshot::Fight)> = None;
    let (engine, mut processor) = aion2_meter::engine::Engine::offline();
    if let Some(mode) = args.iter().position(|a| a == "--target").and_then(|i| args.get(i + 1)) {
        engine.set_target_mode(mode);
    }
    if let Some(map) = start_map {
        engine.note_map_load(map);
    }
    // Recording times count from its start; the file name holds the start in unix seconds.
    let base = path.rsplit("packets-").next().and_then(|s| s.split(|c: char| !c.is_ascii_digit()).next())
        .and_then(|s| s.parse::<i64>().ok()).map_or(1_800_000_000_000, |s| s * 1000);
    let (mut last_arena, mut last_kills, mut next_update, mut last_deaths) = (String::new(), String::new(), 0i64, 0usize);
    let mut gathers = 0usize;
    let mut seen_cd = i64::MIN;
    let mut ready_at: std::collections::HashMap<u32, i64> = std::collections::HashMap::new();
    let mut buff_end: std::collections::HashMap<u32, i64> = std::collections::HashMap::new();
    let (mut seen_gain, mut seen_loot, mut seen_kill) = (0i64, 0i64, 0i64);
    let mut show = |engine: &aion2_meter::engine::Engine, at: i64| {
        aion2_meter::clock::set_override(Some(at));
        let u = engine.update();
        if track {
            let map = aion2_meter::position::map_id();
            if map != last_map {
                println!("[{:>7.1} s] map {:?}", (at - base) as f64 / 1000.0, map);
                last_map = map;
            }
            if let Some(p) = aion2_meter::position::latest().filter(|p| p.at_ms >= last_pos_ms + 2_000) {
                println!("[{:>7.1} s] at ({:.0}, {:.0}, {:.0}) map {:?}", (p.at_ms - base) as f64 / 1000.0, p.x, p.y, p.z, p.map_id);
                last_pos_ms = p.at_ms;
            }
        }
        if fights {
            let f = &u.fight;
            let ended = last_fight.as_ref().filter(|(_, p)| p.battle_time_ms > 0 && p.target.as_ref().is_some_and(|t| t.is_boss)
                && (f.battle_time_ms < p.battle_time_ms || f.target.as_ref().map(|t| &t.name) != p.target.as_ref().map(|t| &t.name)));
            if let Some((t, p)) = ended {
                print_fight(*t - base, p);
            }
            last_fight = Some((at, f.clone()));
        }
        let arena = serde_json::to_string_pretty(&u.arena).unwrap();
        if arena != last_arena {
            println!("[{:>7.1} s] arena: {arena}", (at - base) as f64 / 1000.0);
            last_arena = arena;
        }
        if u.pvp_deaths.len() != last_deaths {
            println!("[{:>7.1} s] enemy player deaths (last 10 min): {}", (at - base) as f64 / 1000.0, u.pvp_deaths.len());
            last_deaths = u.pvp_deaths.len();
        }
        for g in u.gathers.iter().skip(gathers) {
            println!("[{:>7.1} s] gathered: item {} x{} at ({:.0}, {:.0}, {:.0}) map {:?}{}", (at - base) as f64 / 1000.0, g.item, g.amount, g.x, g.y, g.z, g.map_id,
                if g.exact { " (the node's place)" } else { " (your place)" });
        }
        gathers = u.gathers.len();
        for c in u.cooldowns.iter().filter(|c| c.cast_ms > seen_cd) {
            println!("[{:>7.1} s] COOLDOWN: {} ({}) {} ms", (c.cast_ms - base) as f64 / 1000.0, c.name, c.skill, c.cd_ms);
        }
        seen_cd = u.cooldowns.iter().map(|c| c.cast_ms).max().unwrap_or(seen_cd).max(seen_cd);
        // The game's time left (`47 38`) moves a cast: its new ready time.
        for c in &u.cooldowns {
            let ready = c.cast_ms + c.cd_ms as i64;
            if ready_at.insert(c.skill, ready).is_some_and(|was| was != ready) {
                println!("[{:>7.1} s] COOLDOWN LEFT: {} ({}) ready at {:.1} s", (at - base) as f64 / 1000.0, c.name, c.skill, (ready - base) as f64 / 1000.0);
            }
        }
        // A buff on you, once per end time.
        for b in &u.buff_timers {
            if buff_end.insert(b.abnormal, b.end_ms) != Some(b.end_ms) {
                println!("[{:>7.1} s] BUFF: {} ({}) ends at {:.1} s{}", (at - base) as f64 / 1000.0, b.name, b.abnormal, (b.end_ms - base) as f64 / 1000.0,
                    if b.stacks > 1 { format!(" ×{}", b.stacks) } else { String::new() });
            }
        }
        for g in u.soul_gains.iter().filter(|g| g.at_ms > seen_gain) {
            println!("[{:>7.1} s] SOUL kind {:?} +{}", (g.at_ms - base) as f64 / 1000.0, g.kind, g.points);
        }
        for k in u.souls.iter().filter(|k| k.kill.at_ms > seen_kill) {
            println!("[{:>7.1} s] KILL kind {:?} +{} mob {:?} ({:?}) at ({:.0}, {:.0}) map {:?}", (k.kill.at_ms - base) as f64 / 1000.0, k.kill.kind, k.kill.points, k.mob, k.mob_code, k.kill.x, k.kill.y, k.kill.map_id);
        }
        seen_kill = u.souls.iter().map(|k| k.kill.at_ms).max().unwrap_or(seen_kill).max(seen_kill);
        seen_gain = u.soul_gains.iter().map(|g| g.at_ms).max().unwrap_or(seen_gain).max(seen_gain);
        for l in u.loots.iter().filter(|l| l.loot.at_ms > seen_loot) {
            println!("[{:>7.1} s] LOOT item {} mob {} ({:?})", (l.loot.at_ms - base) as f64 / 1000.0, l.loot.item, l.mob, l.mob_code);
        }
        seen_loot = u.loots.iter().map(|l| l.loot.at_ms).max().unwrap_or(seen_loot).max(seen_loot);
        let kills = serde_json::to_string(&u.kills).unwrap();
        if kills != last_kills {
            println!("[{:>7.1} s] kills: {kills}", (at - base) as f64 / 1000.0);
            last_kills = kills;
        }
    };
    let file = std::fs::File::open(&path).expect("cannot open the recording");
    for line in std::io::BufReader::new(file).lines().map_while(Result::ok) {
        let mut parts = line.splitn(3, ' ');
        let (kind, ms, rest) = (parts.next(), parts.next(), parts.next().unwrap_or(""));
        let Some(ms) = ms.and_then(|m| m.parse::<i64>().ok()) else { continue };
        let at = base + ms;
        match kind {
            Some("F") => {
                let Some(frame) = (0..rest.len()).step_by(2).map(|i| u8::from_str_radix(rest.get(i..i + 2)?, 16).ok()).collect::<Option<Vec<u8>>>() else { continue };
                aion2_meter::clock::set_override(Some(at));
                processor.set_override_timestamp(Some(at));
                processor.consume_stream(&frame);
            }
            Some("M") => println!("[{:>7.1} s] mark: {rest}", ms as f64 / 1000.0),
            _ => continue,
        }
        if at >= next_update {
            show(&engine, at);
            next_update = at + 200;
        }
    }
    // Past the last frame: deaths are read 2.5 s late.
    show(&engine, base + 10_000_000);
    if leave {
        engine.note_map_load(1110);
        show(&engine, base + 10_000_100);
    }
    if let Some((t, p)) = last_fight.as_ref().filter(|(_, p)| p.battle_time_ms > 0 && p.target.as_ref().is_some_and(|t| t.is_boss)) {
        println!("(still on at the end)");
        print_fight(*t - base, p);
    }
}

fn print_fight(at: i64, f: &aion2_meter::snapshot::Fight) {
    let t = f.target.as_ref().unwrap();
    println!("[{:>7.1} s] boss fight: {} ({} s, HP {} / {})", at as f64 / 1000.0, t.name, f.battle_time_ms / 1000, t.current_hp, t.max_hp);
    for r in &f.rows {
        let times: Vec<String> = r.death_times.iter().zip(&r.revive_times).map(|(ms, back)| {
            let dead = (back.unwrap_or(f.battle_time_ms) - ms) / 1000;
            format!("{}:{:02}({}s{})", ms / 60_000, ms / 1000 % 60, dead, if back.is_none() { ",end" } else { "" })
        }).collect();
        print!("{:>6} ", r.id);
        println!("  {:<16} {:<12} {:>9.0}/s  dmg {:>11}  hits {:>5}  crit {:>3.0}%  active {:>3.0}%  deaths {} {:<14} taken {:>9} ({} hits){}{}",
            if r.name.is_empty() { format!("#{}", r.id) } else { r.name.clone() }, r.job, r.dps, r.damage, r.hits, r.crit_rate * 100.0,
            r.active_ms as f64 * 100.0 / f.battle_time_ms.max(1) as f64, r.deaths, times.join(","), r.damage_taken, r.hits_taken, if r.is_you { "  YOU" } else { "" }, if r.is_others { "  OTHERS" } else { "" });
        if !r.buffs.is_empty() {
            let b: Vec<String> = r.buffs.iter().take(8).map(|b| format!("{} {:.0}%", b.name, b.up_ms as f64 * 100.0 / f.battle_time_ms.max(1) as f64)).collect();
            println!("         buffs ({}): {}", r.buffs.len(), b.join(" · "));
        }
        if !r.skills.is_empty() {
            println!("         skills: {}", r.skills.len());
        }
    }
}
