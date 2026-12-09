/**
 * Historical distance analysis: compare SplitCue odometer vs positional
 * Haversine across all workouts stored in Supabase.
 *
 * Fetches routes in batches via the Supabase REST API, computes distances,
 * and reports distribution statistics.
 */
const https = require('https');
const fs = require('fs');
const path = require('path');

const SUPABASE_URL = 'https://oakhqqrxsavmoeqlzcny.supabase.co';
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ha2hxcXJ4c2F2bW9lcWx6Y255Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTEyOTgyMDYsImV4cCI6MjEwNjg3NDIwNn0.kLmkWC2SgnSfaGY20s4WXo2n1BauLboEZZQDYbrKs4M';
const EARTH_RADIUS = 6_371_000;
const METERS_PER_MILE = 1_609.344;

function toRad(deg) { return deg * Math.PI / 180; }

function haversine(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(h));
}

function rawHaversineDistance(route) {
  let total = 0;
  for (let i = 1; i < route.length; i++) {
    total += haversine(route[i - 1], route[i]);
  }
  return total;
}

/** Haversine with accuracy-aware filtering: skip moves smaller than the combined accuracy. */
function accuracyAwareDistance(route) {
  let total = 0;
  let anchor = route[0];
  for (let i = 1; i < route.length; i++) {
    const d = haversine(anchor, route[i]);
    const accThreshold = Math.max(2, (anchor.acc || 5) + (route[i].acc || 5)) * 0.5;
    if (d >= accThreshold) {
      total += d;
      anchor = route[i];
    }
  }
  return total;
}

/** Moving-average smoothed distance (window=3). */
function smoothedDistance(route, windowSize = 3) {
  const smoothed = [];
  for (let i = 0; i < route.length; i++) {
    const start = Math.max(0, i - Math.floor(windowSize / 2));
    const end = Math.min(route.length, i + Math.ceil(windowSize / 2));
    let latS = 0, lngS = 0, count = 0;
    for (let j = start; j < end; j++) {
      latS += route[j].lat; lngS += route[j].lng; count++;
    }
    smoothed.push({ lat: latS / count, lng: lngS / count });
  }
  return rawHaversineDistance(smoothed);
}

function percentile(arr, p) {
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function median(arr) { return percentile(arr, 50); }
function mean(arr) { return arr.reduce((s, v) => s + v, 0) / arr.length; }
function stddev(arr) {
  const m = mean(arr);
  return Math.sqrt(arr.reduce((s, v) => s + (v - m) ** 2, 0) / arr.length);
}

// ── Supabase RPC via REST ────────────────────────────────────

function supabaseQuery(sql) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ query: sql });
    const url = new URL(`${SUPABASE_URL}/functions/v1/sql-query`);

    // Use the PostgREST RPC endpoint instead
    const rpcUrl = new URL(`${SUPABASE_URL}/rest/v1/rpc/`);

    // Actually, let's just use the MCP output we already have.
    // Since we can't easily call Supabase from Node, we'll batch via SQL exports.
    reject(new Error('Use file-based approach'));
  });
}

// ── Main: process routes from SQL batch exports ──────────────

async function main() {
  // Read the workout index
  const indexRaw = fs.readFileSync(
    'C:/Users/brand/.cursor/projects/c-Users-brand-Projects-pace-cue/agent-tools/4a9d6ff6-ca67-46ee-8c6a-79f49a7c59fd.txt',
    'utf8'
  );
  const indexMatch = indexRaw.match(/\[[\s\S]*\]/);
  const workouts = JSON.parse(indexMatch[0]);
  console.log(`Index loaded: ${workouts.length} workouts`);

  // Read route data files (will be populated by batch SQL queries)
  const routeDir = path.join(__dirname, '..', 'route_batches');
  if (!fs.existsSync(routeDir)) {
    console.log('\nRoute batch files not found. Run batch extraction first.');
    console.log('Expected directory:', routeDir);
    
    // Output the workout IDs for batch processing
    const ids = workouts.map(w => w.history_id);
    fs.writeFileSync(
      path.join(__dirname, 'workout_ids.json'),
      JSON.stringify(ids, null, 2)
    );
    console.log(`Wrote ${ids.length} workout IDs to scripts/workout_ids.json`);
    return;
  }

  const results = [];
  const batchFiles = fs.readdirSync(routeDir).filter(f => f.endsWith('.json'));
  
  for (const file of batchFiles) {
    const data = JSON.parse(fs.readFileSync(path.join(routeDir, file), 'utf8'));
    for (const workout of data) {
      if (!workout.route || workout.route.length < 20) continue;

      const route = workout.route.map(p => ({
        lat: parseFloat(p.lat),
        lng: parseFloat(p.lng),
        alt: p.alt ? parseFloat(p.alt) : null,
        ts: parseFloat(p.ts),
        dist: parseFloat(p.dist),
        acc: p.acc ? parseFloat(p.acc) : null,
        spd: p.spd ? parseFloat(p.spd) : null,
      }));

      const odometerDist = route[route.length - 1].dist;
      if (!(odometerDist > 100)) continue;

      const havDist = rawHaversineDistance(route);
      const accDist = accuracyAwareDistance(route);
      const smoDist = smoothedDistance(route);

      results.push({
        id: workout.history_id,
        date: workout.completed_at,
        nPts: route.length,
        odometer: odometerDist,
        haversine: havDist,
        accuracyAware: accDist,
        smoothed: smoDist,
        diffPct: (odometerDist - havDist) / havDist * 100,
        accDiffPct: (accDist - havDist) / havDist * 100,
        smoDiffPct: (smoDist - havDist) / havDist * 100,
        distMi: odometerDist / METERS_PER_MILE,
        havMi: havDist / METERS_PER_MILE,
      });
    }
  }

  console.log(`\nProcessed ${results.length} workouts with valid routes\n`);

  if (results.length === 0) {
    console.log('No results to analyze.');
    return;
  }

  // ── Report ─────────────────────────────────────────────────
  const diffs = results.map(r => r.diffPct);
  
  console.log('='.repeat(70));
  console.log('ODOMETER vs RAW HAVERSINE — Distribution of % difference');
  console.log('  (negative = odometer reads shorter than positional Haversine)');
  console.log('='.repeat(70));
  console.log(`  Workouts analyzed:  ${results.length}`);
  console.log(`  Mean:               ${mean(diffs).toFixed(2)}%`);
  console.log(`  Median:             ${median(diffs).toFixed(2)}%`);
  console.log(`  Std dev:            ${stddev(diffs).toFixed(2)}%`);
  console.log(`  Min:                ${Math.min(...diffs).toFixed(2)}%`);
  console.log(`  P10:                ${percentile(diffs, 10).toFixed(2)}%`);
  console.log(`  P25:                ${percentile(diffs, 25).toFixed(2)}%`);
  console.log(`  P75:                ${percentile(diffs, 75).toFixed(2)}%`);
  console.log(`  P90:                ${percentile(diffs, 90).toFixed(2)}%`);
  console.log(`  Max:                ${Math.max(...diffs).toFixed(2)}%`);

  const underCount = diffs.filter(d => d < -1).length;
  const closeEnough = diffs.filter(d => Math.abs(d) <= 1).length;
  const overCount = diffs.filter(d => d > 1).length;
  console.log(`\n  Under by >1%:       ${underCount} (${(underCount/results.length*100).toFixed(1)}%)`);
  console.log(`  Within ±1%:         ${closeEnough} (${(closeEnough/results.length*100).toFixed(1)}%)`);
  console.log(`  Over by >1%:        ${overCount} (${(overCount/results.length*100).toFixed(1)}%)`);

  // Breakdown by distance
  console.log('\n' + '='.repeat(70));
  console.log('BREAKDOWN BY RUN DISTANCE');
  console.log('='.repeat(70));
  const brackets = [
    { label: '< 1 mi', min: 0, max: 1 },
    { label: '1–2 mi', min: 1, max: 2 },
    { label: '2–3 mi', min: 2, max: 3 },
    { label: '3–5 mi', min: 3, max: 5 },
    { label: '5–8 mi', min: 5, max: 8 },
    { label: '8+ mi', min: 8, max: 999 },
  ];
  for (const b of brackets) {
    const subset = results.filter(r => r.havMi >= b.min && r.havMi < b.max);
    if (subset.length === 0) continue;
    const bd = subset.map(r => r.diffPct);
    console.log(`\n  ${b.label} (n=${subset.length}):`);
    console.log(`    Mean: ${mean(bd).toFixed(2)}%  Median: ${median(bd).toFixed(2)}%  Std: ${stddev(bd).toFixed(2)}%`);
    console.log(`    Range: ${Math.min(...bd).toFixed(2)}% to ${Math.max(...bd).toFixed(2)}%`);
  }

  // Worst cases
  console.log('\n' + '='.repeat(70));
  console.log('LARGEST UNDER-COUNTS (odometer << Haversine)');
  console.log('='.repeat(70));
  results.sort((a, b) => a.diffPct - b.diffPct);
  results.slice(0, 10).forEach(r => {
    console.log(`  ${r.diffPct.toFixed(2)}%  odo=${r.odometer.toFixed(0)}m  hav=${r.haversine.toFixed(0)}m  (${r.distMi.toFixed(2)} mi)  ${r.id}`);
  });

  console.log('\n' + '='.repeat(70));
  console.log('LARGEST OVER-COUNTS (odometer >> Haversine)');
  console.log('='.repeat(70));
  results.sort((a, b) => b.diffPct - a.diffPct);
  results.slice(0, 10).forEach(r => {
    console.log(`  ${r.diffPct.toFixed(2)}%  odo=${r.odometer.toFixed(0)}m  hav=${r.haversine.toFixed(0)}m  (${r.distMi.toFixed(2)} mi)  ${r.id}`);
  });

  // Save full results as JSON for further analysis
  fs.writeFileSync(
    path.join(__dirname, 'distance_analysis_results.json'),
    JSON.stringify(results.sort((a, b) => new Date(b.date) - new Date(a.date)), null, 2)
  );
  console.log(`\nFull results saved to scripts/distance_analysis_results.json`);
}

main().catch(console.error);
