import { FEATURE_LABELS, GATE_LABELS } from '@pcbbench/bench/rp2350';

export const gateLabel = (gate: string) => GATE_LABELS.get(gate) ?? gate;

export const featureLabel = (feature: string) => FEATURE_LABELS.get(feature) ?? feature;
