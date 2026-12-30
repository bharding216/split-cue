/**
 * Heart rate zones configuration — visual editor with adjacent-zone auto-adjustment,
 * auto-calculation from max HR, and manual customization.
 */

import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors, Spacing, FontSize, BorderRadius, MaxFontScale } from '../../../../src/constants/theme';
import { hapticTap, hapticSuccess } from '../../../../src/audio/haptics';
import { track } from '../../../../src/analytics/track';
import {
  HeartRateZoneConfig,
  HeartRateZone,
  ZONE_META,
  zoneColor,
  zonesFromMaxHr,
  DEFAULT_MAX_HR,
  DEFAULT_ZONE_CONFIG,
  setZoneUpperBound,
  validateZones,
  loadZoneConfig,
  saveZoneConfig,
} from '../../../../src/heartRate/hrZones';

export default function HeartRateZonesScreen() {
  const router = useRouter();
  const [config, setConfig] = useState<HeartRateZoneConfig>(DEFAULT_ZONE_CONFIG);
  const [editingZone, setEditingZone] = useState<number | null>(null);
  const [editMax, setEditMax] = useState('');
  const [maxHrInput, setMaxHrInput] = useState('');
  const [showMaxHrCalc, setShowMaxHrCalc] = useState(false);
  const [dirty, setDirty] = useState(false);

  useFocusEffect(
    useCallback(() => {
      loadZoneConfig().then((c) => {
        setConfig(c);
        setMaxHrInput(c.maxHr.toString());
      });
    }, []),
  );

  const zones = config.zones;
  const globalMin = zones[0]?.min ?? 100;
  const globalMax = zones[zones.length - 1]?.max ?? 200;

  const updateZones = (nextZones: HeartRateZone[], source?: HeartRateZoneConfig['source']) => {
    setConfig((prev) => ({
      ...prev,
      zones: nextZones,
      source: source ?? 'manual',
    }));
    setDirty(true);
  };

  const handleEditZone = (zone: HeartRateZone) => {
    hapticTap();
    if (editingZone === zone.id) {
      setEditingZone(null);
      return;
    }
    setEditingZone(zone.id);
    setEditMax(zone.max.toString());
  };

  const commitBoundary = (zoneId: number) => {
    const val = parseInt(editMax, 10);
    const zone = zones.find((z) => z.id === zoneId);
    if (!zone || isNaN(val)) return;
    const minAllowed = zone.min + 1;
    const nextZone = zones.find((z) => z.id === zoneId + 1);
    const maxAllowed = nextZone ? nextZone.max - 1 : globalMax;
    const clamped = Math.min(maxAllowed, Math.max(minAllowed, val));
    updateZones(setZoneUpperBound(zones, zoneId, clamped));
    setEditMax(clamped.toString());
  };

  const handleAutoCalc = () => {
    const hr = parseInt(maxHrInput, 10);
    if (isNaN(hr) || hr < 140 || hr > 230) {
      Alert.alert('Invalid max heart rate', 'Enter a value between 140 and 230.');
      return;
    }
    hapticTap();
    const nextZones = zonesFromMaxHr(hr);
    setConfig({ zones: nextZones, maxHr: hr, source: 'max_hr' });
    setDirty(true);
    setShowMaxHrCalc(false);
    setEditingZone(null);
  };

  const handleReset = () => {
    hapticTap();
    setConfig(DEFAULT_ZONE_CONFIG);
    setMaxHrInput(DEFAULT_MAX_HR.toString());
    setDirty(true);
    setEditingZone(null);
  };

  const handleSave = async () => {
    if (!validateZones(config.zones)) {
      Alert.alert('Invalid zones', 'Zone boundaries have gaps or overlaps. Please check your values.');
      return;
    }
    await saveZoneConfig(config);
    hapticSuccess();
    setDirty(false);
    track('hr_zones_saved', { source: config.source, max_hr: config.maxHr });
    router.back();
  };

  const barTotal = globalMax - globalMin;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.heading}>Make it personal.</Text>
      <Text style={styles.subheading}>
        Customize your heart rate zones to match your training.
      </Text>

      {/* Zone bar visualization */}
      <View style={styles.barCard}>
        <View style={styles.barHeader}>
          <View style={styles.barHeaderLeft}>
            <Ionicons name="heart" size={18} color={Colors.danger} />
            <Text style={styles.barTitle}>Your zones</Text>
          </View>
          <Text style={styles.barUnit}>BPM</Text>
        </View>
        <View style={styles.barRow}>
          {zones.map((zone) => {
            const width = barTotal > 0 ? ((zone.max - zone.min + 1) / (barTotal + 1)) * 100 : 20;
            return (
              <View
                key={zone.id}
                style={[styles.barSegment, { width: `${width}%`, backgroundColor: zoneColor(zone.id) }]}
              />
            );
          })}
        </View>
        <View style={styles.barLabels}>
          <Text style={styles.barLabel}>{globalMin} bpm</Text>
          <Text style={styles.barLabel}>{globalMax} bpm</Text>
        </View>
      </View>

      {/* Zone cards */}
      {zones.map((zone) => {
        const meta = ZONE_META.find((m) => m.id === zone.id);
        const color = meta?.color ?? Colors.textMuted;
        const isEditing = editingZone === zone.id;
        const isLast = zone.id === 5;

        return (
          <View key={zone.id}>
            <TouchableOpacity
              style={[styles.zoneCard, isEditing && styles.zoneCardActive]}
              onPress={() => handleEditZone(zone)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ expanded: isEditing }}
            >
              <View style={[styles.zoneBadge, { backgroundColor: color + '22', borderColor: color }]}>
                <Text style={[styles.zoneBadgeText, { color }]}>Z{zone.id}</Text>
              </View>
              <View style={styles.zoneBody}>
                <Text style={styles.zoneName}>{zone.name}</Text>
                <Text style={styles.zoneLabel}>Zone {zone.id}</Text>
              </View>
              <Text style={[styles.zoneRange, { color }]}>
                {zone.min}&ndash;{zone.max}
              </Text>
              <Ionicons
                name={isEditing ? 'chevron-down' : 'chevron-forward'}
                size={18}
                color={Colors.textMuted}
              />
            </TouchableOpacity>

            {isEditing && !isLast && (
              <View style={styles.editRow}>
                <Text style={styles.editLabel}>Upper boundary</Text>
                <View style={styles.editInputRow}>
                  <TouchableOpacity
                    style={styles.editStepBtn}
                    onPress={() => {
                      hapticTap();
                      const v = Math.max(zone.min + 1, parseInt(editMax, 10) - 1);
                      setEditMax(v.toString());
                      updateZones(setZoneUpperBound(zones, zone.id, v));
                    }}
                    hitSlop={8}
                  >
                    <Ionicons name="remove" size={18} color={Colors.textPrimary} />
                  </TouchableOpacity>
                  <TextInput
                    style={styles.editInput}
                    value={editMax}
                    onChangeText={setEditMax}
                    onBlur={() => commitBoundary(zone.id)}
                    onSubmitEditing={() => commitBoundary(zone.id)}
                    keyboardType="number-pad"
                    maxLength={3}
                    returnKeyType="done"
                    maxFontSizeMultiplier={MaxFontScale.display}
                    accessibilityLabel={`Zone ${zone.id} upper boundary`}
                  />
                  <TouchableOpacity
                    style={styles.editStepBtn}
                    onPress={() => {
                      hapticTap();
                      const nextZone = zones.find((z) => z.id === zone.id + 1);
                      const maxAllowed = nextZone ? nextZone.max - 1 : globalMax;
                      const v = Math.min(maxAllowed, parseInt(editMax, 10) + 1);
                      setEditMax(v.toString());
                      updateZones(setZoneUpperBound(zones, zone.id, v));
                    }}
                    hitSlop={8}
                  >
                    <Ionicons name="add" size={18} color={Colors.textPrimary} />
                  </TouchableOpacity>
                  <Text style={styles.editUnit}>bpm</Text>
                </View>
                <Text style={styles.editHint}>
                  Zone {zone.id + 1} will start at {parseInt(editMax, 10) + 1 || '...'} bpm
                </Text>
              </View>
            )}

            {isEditing && isLast && (
              <View style={styles.editRow}>
                <Text style={styles.editHint}>
                  The upper boundary of Zone 5 is your max heart rate. Use the calculator below to adjust it.
                </Text>
              </View>
            )}
          </View>
        );
      })}

      {/* Info hint */}
      <View style={styles.infoRow}>
        <Ionicons name="information-circle-outline" size={16} color={Colors.textMuted} />
        <Text style={styles.infoText}>
          Your zones are used for workout targets and post-run analysis.
        </Text>
      </View>

      {/* Auto-calculate from max HR */}
      <TouchableOpacity
        style={styles.calcToggle}
        onPress={() => { hapticTap(); setShowMaxHrCalc((o) => !o); }}
        activeOpacity={0.7}
      >
        <Ionicons name="calculator-outline" size={18} color={Colors.accent} />
        <Text style={styles.calcToggleText}>
          {showMaxHrCalc ? 'Hide calculator' : 'Calculate from max heart rate'}
        </Text>
        <Ionicons
          name={showMaxHrCalc ? 'chevron-up' : 'chevron-down'}
          size={14}
          color={Colors.accent}
        />
      </TouchableOpacity>

      {showMaxHrCalc && (
        <View style={styles.calcCard}>
          <Text style={styles.calcLabel}>Your max heart rate</Text>
          <Text style={styles.calcHint}>
            If you don't know your max HR, a common estimate is 220 minus your age.
          </Text>
          <View style={styles.calcInputRow}>
            <TextInput
              style={styles.calcInput}
              value={maxHrInput}
              onChangeText={setMaxHrInput}
              keyboardType="number-pad"
              maxLength={3}
              placeholder="195"
              placeholderTextColor={Colors.textMuted}
              returnKeyType="done"
              maxFontSizeMultiplier={MaxFontScale.display}
              accessibilityLabel="Maximum heart rate"
            />
            <Text style={styles.calcUnit}>bpm</Text>
            <TouchableOpacity
              style={styles.calcBtn}
              onPress={handleAutoCalc}
              activeOpacity={0.8}
            >
              <Text style={styles.calcBtnText}>Calculate zones</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Reset */}
      <TouchableOpacity
        style={styles.resetBtn}
        onPress={handleReset}
        activeOpacity={0.7}
      >
        <Ionicons name="refresh-outline" size={16} color={Colors.textSecondary} />
        <Text style={styles.resetBtnText}>Reset example zones</Text>
      </TouchableOpacity>

      {/* Save */}
      <TouchableOpacity
        style={[styles.saveBtn, !dirty && styles.saveBtnDisabled]}
        onPress={handleSave}
        activeOpacity={dirty ? 0.8 : 1}
        disabled={!dirty}
      >
        <Text style={[styles.saveBtnText, !dirty && styles.saveBtnTextDisabled]}>
          Save heart rate zones
        </Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  heading: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    color: Colors.textPrimary,
    marginBottom: Spacing.xs,
  },
  subheading: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginBottom: Spacing.lg,
    lineHeight: 20,
  },
  barCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.lg,
  },
  barHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  barHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  barTitle: { fontSize: FontSize.md, fontWeight: '700', color: Colors.textPrimary },
  barUnit: { fontSize: FontSize.xs, color: Colors.textMuted, fontWeight: '600' },
  barRow: {
    flexDirection: 'row',
    height: 12,
    borderRadius: 6,
    overflow: 'hidden',
    gap: 2,
  },
  barSegment: { height: 12, borderRadius: 4 },
  barLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: Spacing.xs,
  },
  barLabel: { fontSize: FontSize.xs, color: Colors.textMuted, fontWeight: '600' },
  zoneCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    marginBottom: Spacing.xs,
    gap: Spacing.md,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  zoneCardActive: {
    borderColor: Colors.surfaceLight,
  },
  zoneBadge: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.sm,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  zoneBadgeText: { fontSize: FontSize.sm, fontWeight: '800' },
  zoneBody: { flex: 1 },
  zoneName: { fontSize: FontSize.md, fontWeight: '700', color: Colors.textPrimary },
  zoneLabel: { fontSize: FontSize.xs, color: Colors.textMuted, marginTop: 1 },
  zoneRange: { fontSize: FontSize.md, fontWeight: '700', fontVariant: ['tabular-nums'] },
  editRow: {
    backgroundColor: Colors.surface,
    marginTop: -Spacing.xs,
    marginBottom: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
    borderBottomLeftRadius: BorderRadius.md,
    borderBottomRightRadius: BorderRadius.md,
  },
  editLabel: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginBottom: Spacing.xs,
  },
  editInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  editStepBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.surfaceLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  editInput: {
    backgroundColor: Colors.background,
    color: Colors.textPrimary,
    fontSize: FontSize.lg,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    width: 72,
    height: 44,
    borderRadius: BorderRadius.sm,
    textAlign: 'center',
    padding: 0,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  editUnit: { fontSize: FontSize.sm, color: Colors.textMuted, fontWeight: '600' },
  editHint: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: Spacing.xs,
    lineHeight: 18,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.xs,
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
  },
  infoText: { flex: 1, fontSize: FontSize.xs, color: Colors.textMuted, lineHeight: 18 },
  calcToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  calcToggleText: {
    flex: 1,
    fontSize: FontSize.sm,
    color: Colors.accent,
    fontWeight: '600',
  },
  calcCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  calcLabel: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: Spacing.xs,
  },
  calcHint: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    lineHeight: 18,
    marginBottom: Spacing.sm,
  },
  calcInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  calcInput: {
    backgroundColor: Colors.background,
    color: Colors.textPrimary,
    fontSize: FontSize.lg,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    width: 72,
    height: 44,
    borderRadius: BorderRadius.sm,
    textAlign: 'center',
    padding: 0,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  calcUnit: { fontSize: FontSize.sm, color: Colors.textMuted, fontWeight: '600' },
  calcBtn: {
    flex: 1,
    backgroundColor: Colors.accent + '22',
    paddingVertical: Spacing.sm + 2,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
  },
  calcBtnText: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.accent },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    backgroundColor: Colors.surface,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
    marginBottom: Spacing.md,
  },
  resetBtnText: { fontSize: FontSize.md, fontWeight: '600', color: Colors.textSecondary },
  saveBtn: {
    backgroundColor: Colors.primary,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
  },
  saveBtnDisabled: { backgroundColor: Colors.surfaceLight },
  saveBtnText: { fontSize: FontSize.md, fontWeight: '800', color: Colors.black },
  saveBtnTextDisabled: { color: Colors.textMuted },
});
