/**
 * Workout types — full-page modal explaining the four main workout types.
 * Opened from "What's the difference, anyway?" on the workout templates page.
 */

import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors, Spacing, FontSize, BorderRadius } from '../src/constants/theme';

/* ── Effort bar ────────────────────────────────────────────────────── */

const EFFORT_SEGMENTS = 10;

const EFFORT_COLORS = [
  Colors.easy,
  Colors.easy,
  Colors.easy,
  Colors.primaryDim,
  Colors.primaryDim,
  Colors.warning,
  Colors.warning,
  Colors.hard,
  Colors.danger,
  Colors.danger,
];

function EffortBar({ low, high }: { low: number; high: number }) {
  return (
    <View style={effortStyles.wrapper}>
      <Text style={effortStyles.heading}>Typical effort</Text>
      <View style={effortStyles.bar}>
        {Array.from({ length: EFFORT_SEGMENTS }, (_, i) => {
          const active = i + 1 >= low && i + 1 <= high;
          return (
            <View
              key={i}
              style={[
                effortStyles.segment,
                { backgroundColor: active ? EFFORT_COLORS[i] : Colors.surfaceLight },
              ]}
            />
          );
        })}
      </View>
      <View style={effortStyles.labels}>
        <Text style={effortStyles.label}>Easy</Text>
        <Text style={effortStyles.label}>Maximum</Text>
      </View>
    </View>
  );
}

const effortStyles = StyleSheet.create({
  wrapper: { marginTop: Spacing.md, marginBottom: Spacing.sm },
  heading: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: Spacing.xs,
  },
  bar: { flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 8, borderRadius: 4 },
  labels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: Spacing.xs,
  },
  label: { fontSize: FontSize.xs, color: Colors.textMuted },
});

/* ── Workout type data ─────────────────────────────────────────────── */

interface WorkoutType {
  id: string;
  name: string;
  tagline: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
  description: string;
  effortLow: number;
  effortHigh: number;
  whyDoIt: string;
  howItFeels: string;
  example: string;
}

const WORKOUT_TYPES: WorkoutType[] = [
  {
    id: 'easy',
    name: 'Easy Run',
    tagline: 'Build your engine',
    icon: 'footsteps-outline',
    color: Colors.easy,
    description:
      'Low-intensity running that builds your aerobic base. This is the foundation \u2014 most of your weekly running should be at this effort.',
    effortLow: 3,
    effortHigh: 4,
    whyDoIt: 'Builds endurance, promotes recovery, and strengthens your aerobic system without excessive fatigue.',
    howItFeels: "You can hold a full conversation. If you're breathing too hard to chat, slow down.",
    example: '30 min at a comfortable pace',
  },
  {
    id: 'tempo',
    name: 'Tempo Run',
    tagline: 'Get comfortable being uncomfortable',
    icon: 'flash-outline',
    color: Colors.warning,
    description:
      "A sustained, comfortably hard effort. You're working, but you're not racing.",
    effortLow: 6,
    effortHigh: 8,
    whyDoIt: 'Improve your ability to sustain faster paces for longer periods.',
    howItFeels: 'You can speak a few words, but conversation takes effort.',
    example: '10 min easy \u2192 20 min tempo \u2192 10 min easy',
  },
  {
    id: 'intervals',
    name: 'Intervals',
    tagline: 'Run fast. Recover. Repeat.',
    icon: 'timer-outline',
    color: Colors.danger,
    description:
      'Hard efforts followed by easy recovery. By breaking speed work into chunks, you can run faster for more total time.',
    effortLow: 8,
    effortHigh: 9,
    whyDoIt: 'Builds speed, running economy, and mental toughness.',
    howItFeels: 'During hard efforts, talking is limited to a word or two. Recovery should feel genuinely easy.',
    example: '5 \u00d7 (3 min hard, 2 min easy jog)',
  },
  {
    id: 'long',
    name: 'Long Run',
    tagline: 'Go the distance',
    icon: 'trail-sign-outline',
    color: Colors.accent,
    description:
      'Your longest run of the week, done at an easy effort. Time on your feet matters more than pace.',
    effortLow: 3,
    effortHigh: 5,
    whyDoIt: 'Builds endurance, mental resilience, and teaches your body to use fuel efficiently.',
    howItFeels: 'Similar to an easy run, but longer. You should finish tired but not wrecked.',
    example: '60\u201390 min at easy effort',
  },
];

/* ── Expandable card ───────────────────────────────────────────────── */

function WorkoutCard({ item }: { item: WorkoutType }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <View style={styles.card}>
      <TouchableOpacity
        style={styles.cardHeader}
        onPress={() => setExpanded(!expanded)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
      >
        <View style={[styles.iconCircle, { backgroundColor: item.color + '22' }]}>  
          <Ionicons name={item.icon} size={20} color={item.color} />
        </View>
        <View style={styles.cardTitles}>
          <Text style={styles.cardName}>{item.name}</Text>
          <Text style={styles.cardTagline}>{item.tagline}</Text>
        </View>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={Colors.textMuted}
        />
      </TouchableOpacity>

      {expanded && (
        <View style={styles.cardBody}>
          <Text style={styles.bodyText}>{item.description}</Text>
          <EffortBar low={item.effortLow} high={item.effortHigh} />
          <Text style={styles.questionTitle}>Why do it?</Text>
          <Text style={styles.bodyText}>{item.whyDoIt}</Text>
          <Text style={styles.questionTitle}>How should it feel?</Text>
          <Text style={styles.bodyText}>{item.howItFeels}</Text>
          <View style={styles.exampleBox}>
            <Text style={styles.exampleLabel}>Example workout</Text>
            <Text style={styles.exampleText}>{item.example}</Text>
          </View>
        </View>
      )}
    </View>
  );
}

/* ── Screen ─────────────────────────────────────────────────────────── */

export default function WorkoutTypesScreen() {
  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.hero}>Running, decoded.</Text>
        <Text style={styles.intro}>
          Running has enough hard parts. Understanding your workout shouldn't be one of them.
        </Text>

        {WORKOUT_TYPES.map((type) => (
          <WorkoutCard key={type.id} item={type} />
        ))}
      </ScrollView>
    </View>
  );
}

/* ── Styles ──────────────────────────────────────────────────────────── */

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    padding: Spacing.md,
    paddingBottom: Spacing.xxl * 2,
  },
  hero: {
    fontSize: FontSize.xxl,
    fontWeight: '800',
    color: Colors.textPrimary,
    marginBottom: Spacing.sm,
  },
  intro: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    lineHeight: 20,
    marginBottom: Spacing.lg,
  },

  // Card
  card: {
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.lg,
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    overflow: 'hidden',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,
    gap: Spacing.md,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitles: { flex: 1 },
  cardName: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  cardTagline: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    marginTop: 1,
  },

  // Card body
  cardBody: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
  },
  bodyText: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  questionTitle: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
  },
  exampleBox: {
    marginTop: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
  },
  exampleLabel: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    color: Colors.textMuted,
    marginBottom: Spacing.xs,
  },
  exampleText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
});
