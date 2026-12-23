/**
 * Seed a reviewer account for OpenAI plugin submission.
 * Creates a Supabase user with email+password auth and populates
 * cloud_history with sample completed workouts.
 *
 * Run: node scripts/seed-reviewer.mjs
 */

const SUPABASE_URL = 'https://oakhqqrxsavmoeqlzcny.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Set SUPABASE_SERVICE_ROLE_KEY env var');
  process.exit(1);
}

const REVIEWER_EMAIL = 'chatgpt-reviewer@splitcue.app';
const REVIEWER_PASSWORD = 'SplitCue!Rev2026#Qx';

const headers = {
  apikey: SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
};

async function createUser() {
  // Check if user already exists
  const listRes = await fetch(
    `${SUPABASE_URL}/auth/v1/admin/users?page=1&per_page=50`,
    { headers },
  );
  const { users } = await listRes.json();
  const existing = users?.find((u) => u.email === REVIEWER_EMAIL);
  if (existing) {
    console.log('Reviewer account already exists:', existing.id);
    return existing.id;
  }

  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      email: REVIEWER_EMAIL,
      password: REVIEWER_PASSWORD,
      email_confirm: true,
      user_metadata: { display_name: 'ChatGPT Reviewer' },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to create user: ${res.status} ${text}`);
  }

  const user = await res.json();
  console.log('Created reviewer account:', user.id);
  return user.id;
}

function uuid() {
  return crypto.randomUUID();
}

function daysAgo(n) {
  return Date.now() - n * 24 * 60 * 60 * 1000;
}

function split(label, type, plannedSec, actualMs, distM, paceM, paceKm, opts = {}) {
  return {
    label,
    type,
    plannedDurationSec: plannedSec,
    actualDurationMs: actualMs,
    distanceMeters: distM,
    avgPaceMinPerMile: paceM,
    avgPaceMinPerKm: paceKm,
    segmentType: type,
    ...opts,
  };
}

function generateWorkouts() {
  return [
    // 1. Easy run — 3 days ago
    {
      historyId: uuid(),
      completedAt: daysAgo(3),
      data: {
        id: uuid(),
        workoutId: uuid(),
        workoutName: 'Easy Run',
        completedAt: daysAgo(3),
        totalDurationMs: 32 * 60 * 1000,
        totalDistanceMeters: 5150,
        splits: [
          split('Warmup', 'warmup', 300, 305000, 480, 10.25, 6.37),
          split('Run', 'work', 1500, 1510000, 3900, 9.9, 6.15),
          split('Cooldown', 'cooldown', 300, 290000, 450, 10.4, 6.46),
        ],
        tags: ['morning', 'easy'],
        notes: 'Felt good, kept it relaxed.',
        weather: {
          conditionCode: 'clear',
          temperatureC: 12,
          feelsLikeC: 10,
          humidity: 55,
          windSpeedKph: 8,
          precipitationMmPerHour: 0,
          uvIndex: 3,
          daylight: true,
          observedAt: daysAgo(3),
        },
        heartRate: { avg: 142, max: 158, deviceName: 'Polar H10' },
      },
    },
    // 2. Tempo run — 6 days ago
    {
      historyId: uuid(),
      completedAt: daysAgo(6),
      data: {
        id: uuid(),
        workoutId: uuid(),
        workoutName: 'Tempo Run',
        completedAt: daysAgo(6),
        totalDurationMs: 40 * 60 * 1000,
        totalDistanceMeters: 7200,
        splits: [
          split('Warmup', 'warmup', 600, 610000, 1050, 9.4, 5.84),
          split('Tempo 1', 'work', 600, 595000, 1500, 6.4, 3.98, { avgHr: 170, maxHr: 175 }),
          split('Recovery', 'recovery', 120, 125000, 180, 11.2, 6.96, { avgHr: 145, maxHr: 152 }),
          split('Tempo 2', 'work', 600, 598000, 1520, 6.35, 3.95, { avgHr: 172, maxHr: 178 }),
          split('Recovery', 'recovery', 120, 122000, 175, 11.3, 7.02, { avgHr: 148, maxHr: 155 }),
          split('Tempo 3', 'work', 600, 592000, 1530, 6.25, 3.88, { avgHr: 174, maxHr: 180 }),
          split('Cooldown', 'cooldown', 600, 605000, 1050, 9.3, 5.78),
        ],
        tags: ['tempo', 'evening'],
        weather: {
          conditionCode: 'partly_cloudy',
          temperatureC: 18,
          feelsLikeC: 17,
          humidity: 48,
          windSpeedKph: 12,
          precipitationMmPerHour: 0,
          uvIndex: 2,
          daylight: true,
          observedAt: daysAgo(6),
        },
        heartRate: { avg: 162, max: 180, deviceName: 'Polar H10' },
      },
    },
    // 3. Interval session — 10 days ago
    {
      historyId: uuid(),
      completedAt: daysAgo(10),
      data: {
        id: uuid(),
        workoutId: uuid(),
        workoutName: '6x400m Repeats',
        completedAt: daysAgo(10),
        totalDurationMs: 35 * 60 * 1000,
        totalDistanceMeters: 6400,
        splits: [
          split('Warmup', 'warmup', 600, 608000, 1000, 9.8, 6.09),
          split('Rep 1', 'work', 90, 88000, 400, 5.55, 3.45, { avgHr: 175, maxHr: 182 }),
          split('Jog 1', 'recovery', 120, 125000, 200, 10.1, 6.28, { avgHr: 150, maxHr: 160 }),
          split('Rep 2', 'work', 90, 87000, 400, 5.5, 3.42, { avgHr: 177, maxHr: 184 }),
          split('Jog 2', 'recovery', 120, 123000, 200, 9.95, 6.18, { avgHr: 152, maxHr: 162 }),
          split('Rep 3', 'work', 90, 89000, 400, 5.6, 3.48, { avgHr: 178, maxHr: 185 }),
          split('Jog 3', 'recovery', 120, 124000, 200, 10.0, 6.21, { avgHr: 153, maxHr: 163 }),
          split('Rep 4', 'work', 90, 86500, 400, 5.48, 3.4, { avgHr: 179, maxHr: 186 }),
          split('Jog 4', 'recovery', 120, 126000, 200, 10.2, 6.34, { avgHr: 155, maxHr: 165 }),
          split('Rep 5', 'work', 90, 87500, 400, 5.52, 3.43, { avgHr: 180, maxHr: 187 }),
          split('Jog 5', 'recovery', 120, 125000, 200, 10.1, 6.28, { avgHr: 154, maxHr: 164 }),
          split('Rep 6', 'work', 90, 85000, 400, 5.4, 3.36, { avgHr: 182, maxHr: 189 }),
          split('Cooldown', 'cooldown', 600, 610000, 1000, 9.85, 6.12),
        ],
        tags: ['track', 'intervals'],
        heartRate: { avg: 165, max: 189, deviceName: 'Polar H10' },
      },
    },
    // 4. Long run — 14 days ago
    {
      historyId: uuid(),
      completedAt: daysAgo(14),
      data: {
        id: uuid(),
        workoutId: uuid(),
        workoutName: 'Long Run',
        completedAt: daysAgo(14),
        totalDurationMs: 75 * 60 * 1000,
        totalDistanceMeters: 14500,
        splits: [
          split('Mile 1', 'work', 540, 548000, 1609, 8.75, 5.44, { avgHr: 148, maxHr: 155 }),
          split('Mile 2', 'work', 540, 535000, 1609, 8.55, 5.31, { avgHr: 150, maxHr: 157 }),
          split('Mile 3', 'work', 540, 530000, 1609, 8.45, 5.25, { avgHr: 152, maxHr: 159 }),
          split('Mile 4', 'work', 540, 528000, 1609, 8.4, 5.22, { avgHr: 154, maxHr: 161 }),
          split('Mile 5', 'work', 540, 532000, 1609, 8.5, 5.28, { avgHr: 155, maxHr: 162 }),
          split('Mile 6', 'work', 540, 536000, 1609, 8.55, 5.31, { avgHr: 156, maxHr: 163 }),
          split('Mile 7', 'work', 540, 540000, 1609, 8.65, 5.37, { avgHr: 158, maxHr: 165 }),
          split('Mile 8', 'work', 540, 545000, 1609, 8.72, 5.42, { avgHr: 159, maxHr: 166 }),
          split('Mile 9', 'work', 540, 550000, 1218, 8.9, 5.53, { avgHr: 160, maxHr: 167 }),
        ],
        tags: ['weekend', 'long_run'],
        notes: 'Negative-split the last few miles. Solid effort.',
        weather: {
          conditionCode: 'overcast',
          temperatureC: 8,
          feelsLikeC: 5,
          humidity: 72,
          windSpeedKph: 18,
          windGustKph: 28,
          precipitationMmPerHour: 0,
          uvIndex: 1,
          daylight: true,
          observedAt: daysAgo(14),
        },
        heartRate: { avg: 155, max: 167, deviceName: 'Polar H10' },
      },
    },
    // 5. Easy recovery — 17 days ago
    {
      historyId: uuid(),
      completedAt: daysAgo(17),
      data: {
        id: uuid(),
        workoutId: uuid(),
        workoutName: 'Recovery Jog',
        completedAt: daysAgo(17),
        totalDurationMs: 22 * 60 * 1000,
        totalDistanceMeters: 3200,
        splits: [
          split('Easy', 'work', 1200, 1210000, 2800, 11.1, 6.9, { avgHr: 130, maxHr: 140 }),
          split('Cooldown', 'cooldown', 180, 185000, 400, 11.5, 7.15, { avgHr: 125, maxHr: 132 }),
        ],
        tags: ['recovery'],
        heartRate: { avg: 128, max: 140, deviceName: 'Polar H10' },
      },
    },
    // 6. Another easy run — 21 days ago
    {
      historyId: uuid(),
      completedAt: daysAgo(21),
      data: {
        id: uuid(),
        workoutId: uuid(),
        workoutName: 'Morning Easy',
        completedAt: daysAgo(21),
        totalDurationMs: 28 * 60 * 1000,
        totalDistanceMeters: 4800,
        splits: [
          split('Run', 'work', 1500, 1520000, 4200, 9.3, 5.78, { avgHr: 145, maxHr: 155 }),
          split('Cooldown', 'cooldown', 180, 175000, 400, 10.0, 6.21, { avgHr: 135, maxHr: 142 }),
        ],
        tags: ['morning', 'easy'],
        weather: {
          conditionCode: 'clear',
          temperatureC: 15,
          feelsLikeC: 14,
          humidity: 42,
          windSpeedKph: 5,
          precipitationMmPerHour: 0,
          uvIndex: 4,
          daylight: true,
          observedAt: daysAgo(21),
        },
        heartRate: { avg: 143, max: 155, deviceName: 'Polar H10' },
      },
    },
  ];
}

async function seedWorkouts(userId) {
  const workouts = generateWorkouts();

  for (const w of workouts) {
    const row = {
      user_id: userId,
      history_id: w.historyId,
      data: w.data,
      completed_at: new Date(w.completedAt).toISOString(),
    };

    const res = await fetch(`${SUPABASE_URL}/rest/v1/cloud_history`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'return=minimal' },
      body: JSON.stringify(row),
    });

    if (!res.ok) {
      const text = await res.text();
      console.error(`Failed to insert ${w.data.workoutName}:`, res.status, text);
    } else {
      console.log(`  Seeded: ${w.data.workoutName} (${new Date(w.completedAt).toLocaleDateString()})`);
    }
  }
}

async function main() {
  console.log('--- SplitCue Reviewer Account Setup ---\n');

  const userId = await createUser();
  console.log(`\nSeeding ${REVIEWER_EMAIL} with sample workouts...\n`);

  await seedWorkouts(userId);

  console.log('\n--- Reviewer Credentials ---');
  console.log(`Email:    ${REVIEWER_EMAIL}`);
  console.log(`Password: ${REVIEWER_PASSWORD}`);
  console.log(`User ID:  ${userId}`);
  console.log('\nEnter these in the OpenAI dashboard under Review details > Reviewer credentials.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
