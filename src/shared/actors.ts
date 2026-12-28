// Diverse animated cartoon characters with distinct silhouettes, outfits, props,
// expressions, and headgear. Every frame derives strictly from timeline time.
export const poses = [
  'present',
  'think',
  'type',
  'celebrate',
  'explain',
  'warn',
  'fix',
  'clean',
  'point',
  'shock',
] as const;
export type Pose = (typeof poses)[number];

export const characters = [
  'host',
  'creator',
  'technician',
  'cleaner',
  'business',
  'student',
  'doctor',
  'chef',
  'athlete',
  'shopper',
] as const;
export type CharacterId = (typeof characters)[number];

interface CharacterStyle {
  skin: string;
  hair: string;
  shirt: string;
  accent: string;
  trim: string;
  hairStyle: 'fade' | 'bob' | 'curly' | 'ponytail' | 'cap' | 'toque' | 'band' | 'side' | 'bun';
  glasses?: boolean;
  beard?: boolean;
  headphones?: boolean;
  collar?: 'tie' | 'coat' | 'apron' | 'vest' | 'hoodie' | 'none';
  prop?: 'mic' | 'wrench' | 'spray' | 'book' | 'steth' | 'spoon' | 'bag' | 'dumbbell' | 'none';
}

const CHARACTER_STYLES: Record<CharacterId, CharacterStyle> = {
  host: {
    skin: '#e09a72',
    hair: '#1b1c36',
    shirt: '#4f46e5',
    accent: '#fbbf24',
    trim: '#ffffff',
    hairStyle: 'side',
    collar: 'tie',
    prop: 'mic',
  },
  creator: {
    skin: '#c47b54',
    hair: '#221528',
    shirt: '#db2777',
    accent: '#22d3ee',
    trim: '#fdf2f8',
    hairStyle: 'ponytail',
    headphones: true,
    collar: 'hoodie',
    prop: 'none',
  },
  technician: {
    skin: '#b87049',
    hair: '#1e1b2e',
    shirt: '#0284c7',
    accent: '#f59e0b',
    trim: '#e0f2fe',
    hairStyle: 'cap',
    beard: true,
    collar: 'vest',
    prop: 'wrench',
  },
  cleaner: {
    skin: '#f0b892',
    hair: '#2b1e2e',
    shirt: '#0d9488',
    accent: '#38bdf8',
    trim: '#ffffff',
    hairStyle: 'bun',
    collar: 'apron',
    prop: 'spray',
  },
  business: {
    skin: '#d9956c',
    hair: '#1f2937',
    shirt: '#1e293b',
    accent: '#10b981',
    trim: '#f8fafc',
    hairStyle: 'fade',
    glasses: true,
    collar: 'tie',
    prop: 'none',
  },
  student: {
    skin: '#eab084',
    hair: '#271e30',
    shirt: '#7c3aed',
    accent: '#facc15',
    trim: '#ede9fe',
    hairStyle: 'curly',
    glasses: true,
    collar: 'none',
    prop: 'book',
  },
  doctor: {
    skin: '#c9825c',
    hair: '#171726',
    shirt: '#f8fafc',
    accent: '#0ea5e9',
    trim: '#0f766e',
    hairStyle: 'bob',
    collar: 'coat',
    prop: 'steth',
  },
  chef: {
    skin: '#e5a377',
    hair: '#2c1d18',
    shirt: '#ffffff',
    accent: '#ef4444',
    trim: '#1f2937',
    hairStyle: 'toque',
    beard: true,
    collar: 'apron',
    prop: 'spoon',
  },
  athlete: {
    skin: '#9d5d3d',
    hair: '#161420',
    shirt: '#ea580c',
    accent: '#a3e635',
    trim: '#ffffff',
    hairStyle: 'band',
    collar: 'none',
    prop: 'dumbbell',
  },
  shopper: {
    skin: '#f2c09a',
    hair: '#2a1829',
    shirt: '#059669',
    accent: '#fb7185',
    trim: '#fef3c7',
    hairStyle: 'bob',
    collar: 'none',
    prop: 'bag',
  },
};

function defaultCharacterForTopic(topic: string, seed: number): CharacterId {
  const poolByTopic: Record<string, CharacterId[]> = {
    business: ['business', 'host', 'creator'],
    banking: ['business', 'host', 'shopper'],
    education: ['student', 'host', 'creator'],
    product: ['shopper', 'creator', 'cleaner', 'host'],
    motivation: ['athlete', 'creator', 'host', 'student'],
    technology: ['creator', 'technician', 'student', 'business'],
    health: ['doctor', 'athlete', 'cleaner'],
    travel: ['creator', 'shopper', 'host'],
    food: ['chef', 'shopper', 'creator'],
    cinema: ['creator', 'host', 'student'],
  };
  const pool = poolByTopic[topic] || characters;
  return pool[Math.abs(seed) % pool.length];
}

export function pickCharacter(
  explicit: CharacterId | undefined,
  topic: string,
  seed: number
): CharacterId {
  if (explicit && characters.includes(explicit)) return explicit;
  return defaultCharacterForTopic(topic, seed);
}

export function performer(
  c: CanvasRenderingContext2D,
  seed: number,
  pose: Pose,
  ms: number,
  energy: number,
  topic: string,
  characterOverride?: CharacterId
) {
  const t = ms / 1000;
  const { sin, cos, PI } = Math;
  const dark = '#161533';
  const paper = '#fffbf4';
  const gold = '#ffb949';
  const mint = '#69ebcd';
  const alertRed = '#ef4444';

  const charId = pickCharacter(characterOverride, topic, seed);
  const style = CHARACTER_STYLES[charId];
  const { skin, hair, shirt, accent, trim } = style;
  const lift = sin(t * 3.1 + seed) * 3.2;

  const dot = (x: number, y: number, r: number, color: string) => {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, PI * 2);
    c.fill();
  };
  const box = (x: number, y: number, w: number, h: number, r: number, color: string) => {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fill();
  };
  const stroke = (a: number, b: number, x: number, y: number, width: number, color: string) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(a, b);
    c.lineTo(x, y);
    c.stroke();
  };

  const isNegative = pose === 'warn' || pose === 'shock';

  c.save();
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.translate(0, lift);

  // Ground shadow
  c.fillStyle = '#14143628';
  c.beginPath();
  c.ellipse(0, 118, 138, 14, 0, 0, PI * 2);
  c.fill();

  // Back hair layer for long styles
  if (style.hairStyle === 'bob') {
    box(-62, -92, 124, 142, 48, hair);
  } else if (style.hairStyle === 'ponytail') {
    c.save();
    c.translate(48, -68);
    c.rotate(0.28 + 0.08 * sin(t * 3.6));
    box(-14, 0, 32, 86, 16, hair);
    box(-14, -4, 32, 14, 7, accent);
    c.restore();
  } else if (style.hairStyle === 'bun') {
    dot(0, -118, 28, hair);
    box(-18, -104, 36, 10, 5, accent);
  }

  // Contextual side callout matched to POSE (no repeated generic "..." bubble!)
  if (pose === 'think') {
    const x = 128 + 7 * cos(t * 2.2);
    const y = -76 + 8 * sin(t * 2.2);
    for (let j = 0; j < 8; j++) {
      const a = (j * PI) / 4;
      stroke(x + 34 * cos(a), y + 34 * sin(a), x + 42 * cos(a), y + 42 * sin(a), 4, gold);
    }
    dot(x, y, 25, gold);
    box(x - 10, y + 17, 20, 15, 4, dark);
    stroke(x - 8, y - 3, x, y + 9, 4, paper);
    stroke(x + 8, y - 3, x, y + 9, 4, paper);
  } else if (pose === 'warn' || pose === 'shock') {
    const x = 126 + 4 * sin(t * 14);
    const y = -74 + 5 * cos(t * 4);
    c.save();
    c.translate(x, y);
    c.beginPath();
    c.moveTo(0, -40);
    c.lineTo(42, 32);
    c.lineTo(-42, 32);
    c.closePath();
    c.fillStyle = alertRed;
    c.fill();
    c.lineWidth = 5;
    c.strokeStyle = paper;
    c.stroke();
    box(-5, -18, 10, 27, 4, paper);
    dot(0, 19, 6, paper);
    c.restore();
  } else if (pose === 'clean') {
    // Gleaming animated sparkle cluster
    for (let i = 0; i < 3; i++) {
      const px = [118, 146, -118][i];
      const py = [-74, -22, -56][i];
      const s = 0.75 + 0.35 * sin(t * 6 + i * 2);
      c.save();
      c.translate(px, py);
      c.scale(s, s);
      c.fillStyle = i === 1 ? gold : '#38bdf8';
      c.beginPath();
      for (let k = 0; k < 8; k++) {
        const r = k % 2 === 0 ? 18 : 6;
        const a = (k * PI) / 4;
        if (k === 0) c.moveTo(r * cos(a), r * sin(a));
        else c.lineTo(r * cos(a), r * sin(a));
      }
      c.closePath();
      c.fill();
      c.restore();
    }
  } else if (pose === 'fix') {
    // Turning gear badge
    c.save();
    c.translate(124, -72);
    c.rotate(t * 1.9);
    dot(0, 0, 24, accent);
    for (let k = 0; k < 8; k++) {
      c.save();
      c.rotate((k * PI) / 4);
      box(-6, -32, 12, 12, 3, accent);
      c.restore();
    }
    dot(0, 0, 11, dark);
    c.restore();
  } else if (pose === 'explain') {
    const x = 126 + 6 * cos(t * 2);
    const y = -74 + 6 * sin(t * 2);
    box(x - 48, y - 34, 96, 68, 16, dark);
    // Clean mini checklist bars inside speech card
    for (let i = 0; i < 3; i++) {
      dot(x - 28, y - 14 + i * 15, 5, i === 0 ? mint : accent);
      box(x - 16, y - 17 + i * 15, 48 - i * 8, 6, 3, paper);
    }
  } else if (pose === 'point') {
    // Animated emphasis ring + arrow
    const x = 132 + 6 * sin(t * 5);
    const y = -58;
    dot(x, y, 22, accent);
    stroke(x - 9, y, x + 9, y, 5, paper);
    stroke(x + 2, y - 8, x + 10, y, 5, paper);
    stroke(x + 2, y + 8, x + 10, y, 5, paper);
  }

  // Torso & outfit silhouette
  box(-66, 7, 132, 112, 38, shirt);

  // Character-specific outfit details
  if (style.collar === 'tie') {
    c.fillStyle = trim;
    c.beginPath();
    c.moveTo(-24, 9);
    c.lineTo(0, 56);
    c.lineTo(24, 9);
    c.closePath();
    c.fill();
    c.fillStyle = accent;
    c.beginPath();
    c.moveTo(-7, 16);
    c.lineTo(7, 16);
    c.lineTo(10, 62);
    c.lineTo(0, 76);
    c.lineTo(-10, 62);
    c.closePath();
    c.fill();
  } else if (style.collar === 'coat') {
    box(-18, 10, 36, 106, 8, accent);
    stroke(-22, 12, -22, 112, 4, trim);
    stroke(22, 12, 22, 112, 4, trim);
  } else if (style.collar === 'apron') {
    box(-44, 34, 88, 84, 16, trim);
    box(-26, 62, 52, 28, 8, accent);
    stroke(-34, 10, -34, 38, 7, trim);
    stroke(34, 10, 34, 38, 7, trim);
  } else if (style.collar === 'vest') {
    box(-46, 18, 92, 98, 16, '#facc15');
    box(-46, 74, 92, 10, 3, '#e2e8f0');
    box(-46, 94, 92, 10, 3, '#e2e8f0');
    box(-18, 14, 36, 34, 10, shirt);
  } else if (style.collar === 'hoodie') {
    stroke(-20, 26, -20, 68, 5, trim);
    stroke(20, 26, 20, 68, 5, trim);
    dot(-20, 70, 5, accent);
    dot(20, 70, 5, accent);
  }

  // Neck
  box(-18, -18, 36, 43, 14, skin);

  // Arms & pose gestures
  for (const d of [-1, 1]) {
    const up =
      pose === 'celebrate' ||
      pose === 'shock' ||
      (d === 1 && pose !== 'type' && pose !== 'warn') ||
      (pose === 'clean' && d === 1) ||
      (pose === 'fix' && d === 1);
    const elbowY = up ? 46 : 80;
    const elbowX = d * (up ? 94 : 80);
    let x = d * 120;
    let y = up ? 4 + sin(t * 5 + d) * 8 : 88;
    if (pose === 'celebrate') {
      y = -62 + 8 * sin(t * 6);
      x = d * (142 + 8 * sin(t * 4));
    } else if (pose === 'shock') {
      x = d * 76;
      y = -48 + 4 * sin(t * 14);
    } else if (pose === 'warn' && d === 1) {
      x = 104;
      y = -24 + 5 * sin(t * 8);
    } else if (pose === 'think' && d === 1) {
      x = 34;
      y = -9;
    } else if (pose === 'type') {
      x = d * 41;
      y = 78 + 7 * sin(t * 14 + d);
    } else if (pose === 'point' && d === 1) {
      x = 128;
      y = -18;
    } else if (pose === 'clean' && d === 1) {
      x = 96 + 22 * sin(t * 7);
      y = 4 + 12 * cos(t * 7);
    } else if (pose === 'fix' && d === 1) {
      x = 108;
      y = 2 + 16 * sin(t * 6);
    }

    stroke(d * 44, 34, elbowX, elbowY, 34, shirt);
    stroke(elbowX, elbowY, x, y, 20, charId === 'cleaner' ? '#38bdf8' : skin);
    dot(x, y, 13, charId === 'cleaner' ? '#38bdf8' : skin);

    // Character hand props
    if (d === 1 && pose !== 'type' && pose !== 'celebrate' && pose !== 'shock') {
      if (style.prop === 'wrench' || pose === 'fix') {
        c.save();
        c.translate(x + 4, y - 6);
        c.rotate(-0.6 + 0.35 * sin(t * 6));
        box(-6, -48, 12, 54, 4, '#cbd5e1');
        dot(0, -48, 15, '#94a3b8');
        dot(5, -53, 8, dark);
        c.restore();
      } else if (style.prop === 'spray' || pose === 'clean') {
        c.save();
        c.translate(x + 6, y - 4);
        box(-16, -8, 32, 42, 9, '#ffffff');
        box(-12, 8, 24, 18, 4, '#38bdf8');
        box(-6, -22, 12, 16, 4, accent);
        box(-4, -28, 24, 9, 4, '#0284c7');
        // Spray mist dots
        for (let m = 0; m < 4; m++) {
          const p = (t * 2.5 + m * 0.25) % 1;
          dot(24 + p * 34, -24 + (m - 1.5) * 10 * p, 3.5 * (1 - p * 0.4), '#7dd3fc');
        }
        c.restore();
      } else if (style.prop === 'mic') {
        c.save();
        c.translate(x + 2, y - 10);
        c.rotate(-0.3);
        box(-5, -24, 10, 32, 4, dark);
        dot(0, -28, 11, accent);
        c.restore();
      } else if (style.prop === 'spoon') {
        c.save();
        c.translate(x + 4, y - 8);
        c.rotate(-0.4 + 0.2 * sin(t * 5));
        box(-4, -44, 8, 48, 4, '#92400e');
        dot(0, -48, 13, '#d97706');
        c.restore();
      } else if (style.prop === 'dumbbell') {
        c.save();
        c.translate(x, y - 6);
        box(-22, -5, 44, 10, 4, '#475569');
        box(-26, -16, 12, 32, 4, dark);
        box(14, -16, 12, 32, 4, dark);
        c.restore();
      }
    }
  }

  // Head assembly
  c.save();
  c.translate(0, -57);
  c.rotate(0.05 * sin(3 * t) + (pose === 'think' ? 0.13 : isNegative ? -0.07 : 0));

  // Base hair dome & ears
  dot(0, -9, 58, hair);
  dot(-49, 10, 12, skin);
  dot(49, 10, 12, skin);

  // Face shape
  box(-49, -46, 98, 110, 44, skin);

  // Hair / Headgear variations
  if (style.hairStyle === 'curly') {
    for (let j = -2; j <= 2; j++) dot(19 * j, -44 + 4 * j * j, 20, hair);
  } else if (style.hairStyle === 'cap') {
    dot(0, -34, 52, accent);
    box(-52, -32, 104, 16, 7, accent);
    box(4, -22, 68, 13, 6, dark);
  } else if (style.hairStyle === 'toque') {
    box(-44, -64, 88, 36, 10, '#f8fafc');
    dot(-28, -74, 24, '#ffffff');
    dot(0, -82, 28, '#ffffff');
    dot(28, -74, 24, '#ffffff');
    box(-46, -42, 92, 14, 4, accent);
  } else if (style.hairStyle === 'band') {
    box(-51, -38, 102, 15, 6, accent);
    box(-52, -56, 104, 24, 12, hair);
  } else if (style.hairStyle === 'fade') {
    box(-49, -62, 98, 30, 14, hair);
  } else {
    c.save();
    c.rotate(-0.2);
    box(-56, -62, 100, 34, 18, hair);
    c.restore();
  }

  // Headphones accessory for creator
  if (style.headphones) {
    c.strokeStyle = accent;
    c.lineWidth = 8;
    c.beginPath();
    c.arc(0, -10, 56, PI * 1.04, PI * 1.96);
    c.stroke();
    box(-64, -4, 16, 36, 8, dark);
    box(48, -4, 16, 36, 8, dark);
    box(-61, 2, 10, 24, 5, accent);
    box(51, 2, 10, 24, 5, accent);
  }

  // Optional beard
  if (style.beard) {
    c.fillStyle = hair;
    c.beginPath();
    c.arc(0, 22, 42, 0.1 * PI, 0.9 * PI);
    c.fill();
    // Mouth cutout area kept legible with skin oval
    box(-20, 26, 40, 20, 10, skin);
  }

  // Eyes, glasses & expressive eyebrows
  for (const d of [-1, 1]) {
    const x = d * 20;
    if (style.glasses) {
      c.strokeStyle = dark;
      c.lineWidth = 3.5;
      c.beginPath();
      c.arc(x, 10, 16, 0, PI * 2);
      c.stroke();
    }
    if (t % 3.2 < 0.11) {
      stroke(x - 5, 10, x + 5, 10, 3, dark);
    } else {
      dot(x, 10, isNegative ? 5 : 4.5, dark);
      dot(x + 1.5, 8.5, 1.5, paper);
    }
    // Expressive brows based on pose!
    if (isNegative) {
      stroke(x - 8, d * -4 - 13, x + 8, d * 4 - 13, 4.5, dark);
    } else if (pose === 'think') {
      stroke(x - 7, -12 + (d > 0 ? -4 : 2), x + 7, -12 + (d > 0 ? -2 : 0), 4, dark);
    } else {
      stroke(x - 7, -12, x + 7, -13, 4, dark);
    }
  }
  if (style.glasses) stroke(-4, 8, 4, 8, 3, dark);

  // Expressive mouth reacting to voice energy & emotion
  if (pose === 'shock') {
    c.fillStyle = dark;
    c.beginPath();
    c.ellipse(0, 37, 10, 11 + energy * 4, 0, 0, PI * 2);
    c.fill();
  } else if (pose === 'warn') {
    c.strokeStyle = dark;
    c.lineWidth = 4.5;
    c.beginPath();
    c.arc(0, 44, 11, PI * 1.15, PI * 1.85);
    c.stroke();
  } else {
    c.beginPath();
    c.ellipse(0, 33, 11, 3.5 + Math.min(1, energy) * 8, 0, 0, PI);
    c.fillStyle = dark;
    c.fill();
  }

  c.restore(); // end head

  // Lower props
  if (pose === 'type') {
    box(-99, 49, 198, 74, 10, dark);
    dot(0, 85, 11, mint);
    box(-111, 117, 222, 9, 4, '#a1a2c4');
  } else if (style.prop === 'book' || topic === 'education') {
    for (const d of [-1, 1]) {
      c.save();
      c.translate(0, 68);
      c.rotate(d * -0.14);
      box(d < 0 ? -70 : 0, 0, 70, 54, 5, paper);
      for (let j = 0; j < 3; j++) stroke(d * 12, 12 + j * 12, d * 55, 12 + j * 12, 3, shirt);
      c.restore();
    }
  } else if (style.prop === 'steth') {
    c.strokeStyle = '#334155';
    c.lineWidth = 6;
    c.beginPath();
    c.arc(0, 18, 28, 0.1 * PI, 0.9 * PI);
    c.stroke();
    dot(0, 54, 9, '#94a3b8');
  } else if (style.prop === 'bag') {
    box(-108, 66, 56, 56, 10, accent);
    c.strokeStyle = trim;
    c.lineWidth = 5;
    c.beginPath();
    c.arc(-80, 66, 16, PI, 0);
    c.stroke();
  }

  // Confetti burst for celebration
  if (pose === 'celebrate') {
    for (let k = 0; k < 22; k++) {
      const a = k * 2.4;
      box(154 * cos(a), ((t * 74 + k * 51) % 220) - 125, 6, 12, 2, [mint, gold, accent][k % 3]);
    }
  }

  c.restore();
}

export function setDesign(c: CanvasRenderingContext2D, mode: number, t: number, ink: string, accent: string) {
  c.save();
  c.globalAlpha = 0.12;
  c.strokeStyle = ink;
  c.fillStyle = accent;
  c.lineWidth = 1.3;
  if (mode === 0) {
    for (let i = -5; i < 7; i++) {
      c.beginPath();
      c.moveTo(270 + i * 34, 426);
      c.lineTo(270 + i * 176, 960);
      c.stroke();
    }
    for (let i = 0; i < 10; i++) {
      const y = 428 + Math.pow((i + t * 0.65) % 10, 2) * 5.5;
      c.fillRect(0, y, 540, 2);
    }
  } else if (mode === 1) {
    for (let i = -1; i < 4; i++) {
      c.beginPath();
      c.moveTo(-50, 660 + i * 76);
      c.bezierCurveTo(250, 430 + 98 * Math.sin(t + i), 320, 870, 590, 430 + i * 91);
      c.lineTo(590, 960);
      c.lineTo(-50, 960);
      c.fill();
    }
  } else if (mode === 2) {
    for (let j = 0; j < 14; j++) {
      const x = (j * 52 + t * 13) % 720 - 70;
      const y = 470 + Math.cos(j * 17) * 88;
      c.fillRect(x, y, 49, 960 - y);
      c.fillStyle = ink;
      for (let k = 0; k < 5; k++) c.fillRect(x + 7, y + 10 + k * 29, 26, 10);
      c.fillStyle = accent;
    }
  } else {
    c.translate(270, 410);
    c.rotate(t * 0.09);
    for (let i = 0; i < 22; i++) {
      c.rotate(Math.PI / 11);
      c.beginPath();
      c.moveTo(0, 130);
      c.lineTo(-52, 680);
      c.lineTo(52, 680);
      c.fill();
    }
  }
  c.restore();
}