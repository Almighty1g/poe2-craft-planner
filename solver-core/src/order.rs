use std::cmp::Ordering;

/// solverSorted: the places of list by their values, lowest first, in the very order that the JavaScript gives. A long list goes by the first 32 bits of the numbers only, and
/// places with the same ones stay as they stood.
pub fn sorted(list: &mut Vec<u32>, v: &[f64]) {
    let n = list.len();
    if n < 50000 {
        list.sort_unstable_by(|&x, &y| { let (a, b) = (v[x as usize], v[y as usize]); if a < b { Ordering::Less } else if a > b { Ordering::Greater } else { x.cmp(&y) } });
        return;
    }
    let mut keys: Vec<u32> = list.iter().map(|&i| (v[i as usize].to_bits() >> 32) as u32).collect();
    let (mut to, mut next) = (vec![0u32; n], vec![0u32; n]);
    for shift in [0, 16] {
        let mut at = vec![0u32; 65537];
        for &k in &keys { at[(k >> shift & 65535) as usize + 1] += 1; }
        for k in 0..65536 { at[k + 1] += at[k]; }
        for (&i, &k) in list.iter().zip(&keys) { let q = &mut at[(k >> shift & 65535) as usize]; to[*q as usize] = i; next[*q as usize] = k; *q += 1; }
        std::mem::swap(list, &mut to); std::mem::swap(&mut keys, &mut next);
    }
}
