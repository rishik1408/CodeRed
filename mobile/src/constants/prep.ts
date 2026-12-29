/** Preparation steps by procedure code, shown with a booked visit. */
export const PREP_GUIDANCE: Record<string, string[]> = {
  LIPID_FASTING: [
    'Fast 10–12 hours prior (no food, tea, coffee, or milk).',
    'Plain water is permitted and encouraged.',
    'Take regular BP/thyroid morning tablets only if advised by doctor.',
  ],
  ULTRASOUND_ABD: [
    '6–8 hours fasting before abdominal ultrasound scan.',
    'Drink 3–4 glasses of water 45 mins prior for full bladder (pelvic/KUB).',
    'Carry previous scan films or lab reports.',
  ],
  MRI_SCAN: [
    'Remove all metallic jewelry, watches, belts, and hairpins.',
    'Inform Radiology desk if you have a pacemaker, stent, or implants.',
  ],
  XRAY_KNEE: [
    'No fasting required; wear comfortable loose-fitting clothing.',
    'Bring prior orthopedic X-ray films if available.',
  ],
};
