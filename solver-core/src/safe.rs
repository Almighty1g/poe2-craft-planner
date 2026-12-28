use crate::graph::{GONE, Graph, NONE, REVEAL};
use crate::work::{End, Talk};

/// solverSafeWork: from which places can the craft be finished for certain? The set shrinks until every place in it has a step that stays inside of it and can make progress. Returns the
/// places, and for each the step that was found. down: the places from the last to the first.
pub async fn safe(talk: &Talk, g: &Graph, given: Option<Vec<u8>>, down: bool) -> Result<(Vec<u8>, Vec<u32>), End> {
    let n = g.places; let mut safe = given.unwrap_or_else(|| vec![1; n]); let mut first = vec![NONE; n]; let mut looks = 0u32;
    loop {
        let mut reach: Vec<u8> = (0..n).map(|i| (g.done[i] != 0 && safe[i] != 0) as u8).collect(); first.fill(NONE);
        loop {
            let mut grew = false;
            for k in 0..n {
                let i = if down { n - 1 - k } else { k }; looks = looks.wrapping_add(1); if looks & 131071 == 0 { talk.rest(0).await?; } if reach[i] != 0 || safe[i] == 0 { continue; }
                if let Some(u) = g.every(i).find(|&u| g.kind[g.entry(u)] & GONE == 0 && g.some(u, &reach) && g.all(u, &safe)) { reach[i] = 1; first[i] = u; grew = true; }
            }
            if !grew { break; }
        }
        // (A mark can be another number than 1: only whether there is one counts, as in the comparison below.)
        if safe == reach { return Ok((reach, first)); } safe = reach;
    }
}
const _: () = assert!(GONE & REVEAL == 0);
