export interface ProgrammePoint {
  title: string;
  body: string;
}

export interface ProgrammeContent {
  slug: string;
  aliases?: string[];
  navLabel: string;
  title: string;
  kicker: string;
  lead: string;
  crest: string;
  hero?: string;
  points: string[];
  sections: Array<{ heading: string; body?: string; points?: ProgrammePoint[] }>;
}

export const companyLegal = {
  copyright:
    "© 2026 TIDI Sports Academy Ltd • Company No. 15781825 • ICO registration: ZC243101",
  office:
    "Registered in England and Wales. Registered office: 167–169 Great Portland Street, 5th Floor, London, W1W 5PF.",
  ip: "Intellectual property: All rights in original content owned by TIDI Sports Academy Ltd are reserved under the Copyright, Designs and Patents Act 1988 and applicable UK intellectual property law. No unauthorised copying, reproduction or distribution is permitted, except as allowed by law. Third-party rights remain with their respective owners.",
};

export const socialLinks = [
  { label: "Facebook", href: "https://www.facebook.com/share/19tBTDSUcA/?mibextid=wwXlfr" },
  { label: "Instagram", href: "https://www.instagram.com/tidi_sports/" },
  { label: "X", href: "https://x.com/royalgbfc" },
];

export const marqueeItems = [
  "Being “TIDI” is better than being “Messi”",
  "An Elite Academy Development Hub",
  "TOTAL Development",
];

export const programmes: ProgrammeContent[] = [
  {
    slug: "tidi-clinic",
    navLabel: "TIDI Clinic",
    title: "TIDI Clinic",
    kicker: "Individual development",
    lead: "1:1 and small group sessions that work on specific individual development needs.",
    crest: "/crests/clinic.webp",
    points: [
      "Focused 1:1 and small-group coaching",
      "Sessions built around individual development needs",
      "Technique, confidence and decision-making",
    ],
    sections: [
      {
        heading: "Personal attention. Purposeful progress.",
        body: "TIDI Clinic gives players dedicated coaching time to work on the details that matter most to their game. Sessions stay small so coaches can observe closely, give precise feedback and set the next challenge.",
      },
      {
        heading: "Coming soon",
        body: "Clinic dates and booking details will be published on this page. Register your interest or contact the academy and we will share the latest information as soon as it is available.",
      },
    ],
  },
  {
    slug: "tidi-soccer-school",
    navLabel: "TIDI Soccer School",
    title: "TIDI Soccer School",
    kicker: "Learn, play and develop",
    lead: "Learn, play and develop confidence through enjoyable football sessions.",
    crest: "/crests/soccer-school.webp",
    points: [
      "Fundamental football skills",
      "Ball control and coordination",
      "Teamwork and confidence",
    ],
    sections: [
      {
        heading: "A first step into the TIDI way.",
        body: "Soccer School is designed for younger players who are discovering the game. Sessions keep football enjoyable while building movement, ball familiarity, listening skills and the confidence to try new things.",
      },
      {
        heading: "Coming soon",
        body: "Full Soccer School times, venues and joining details will be published here. Register your interest to hear when places open.",
      },
    ],
  },
  {
    slug: "tidi-fitness",
    aliases: ["fitness"],
    navLabel: "TIDI Fitness",
    title: "Build your strength. Unlock your potential.",
    kicker: "TIDI Sports Academy / Fitness development",
    lead: "TiDi Fitness combines strength and conditioning principles with an understanding of how athletes move, develop and perform. Our approach focuses on building physical confidence, improving movement quality and supporting long-term athletic development.",
    crest: "/crests/fitness.webp",
    hero: "/photos/fitness-hero.webp",
    points: [
      "Speed, agility and coordination",
      "Age-appropriate strength and conditioning",
      "Football-specific endurance",
      "Mobility and movement quality",
    ],
    sections: [
      {
        heading: "The TiDi Fitness approach",
        body: "Stronger foundations. Better athletes.",
        points: [
          { title: "01 Strength", body: "Build physical foundations through purposeful, age-appropriate strength development." },
          { title: "02 Movement", body: "Develop coordination, mobility, balance and efficient movement patterns." },
          { title: "03 Conditioning", body: "Improve fitness, resilience and the capacity to meet the demands of sport." },
        ],
      },
      {
        heading: "Train with purpose.",
        body: "At TiDi Fitness, physical development is about more than strength or speed. We focus on helping athletes understand how their bodies move, why they train and how consistent, purposeful practice supports long-term progress.",
        points: [
          { title: "01 / Understand — Know your body.", body: "Develop awareness of movement, physical capabilities and the importance of good training habits." },
          { title: "02 / Develop — Build with intent.", body: "Approach every session with purpose, focusing on movement quality, technique and gradual progression." },
          { title: "03 / Progress — Grow with confidence.", body: "Build physical confidence through consistent effort, appropriate challenges and individual development." },
        ],
      },
      {
        heading: "Progress at your pace.",
        body: "Every athlete develops differently. TiDi Fitness promotes a progressive approach to physical development, helping individuals build strong foundations, improve their capabilities and develop confidence through purposeful, age-appropriate training.",
        points: [
          { title: "01 / Foundation — Build the base.", body: "Develop coordination, balance, mobility and fundamental movement skills while establishing positive training habits." },
          { title: "02 / Development — Develop your ability.", body: "Build strength, conditioning and movement efficiency through appropriate challenges and consistent practice." },
          { title: "03 / Progression — Perform with confidence.", body: "Apply improved physical capabilities to sporting performance while supporting long-term development and wellbeing." },
        ],
      },
    ],
  },
  {
    slug: "tidi-futsal",
    navLabel: "TIDI Futsal",
    title: "TIDI Futsal",
    kicker: "Think faster. Play smarter.",
    lead: "Think faster. Play smarter. Express yourself in tight spaces.",
    crest: "/crests/futsal.webp",
    points: [
      "Close control and quick combinations",
      "Creativity in small-sided games",
      "Scanning and spatial awareness",
      "Fast transitions and tactical decisions",
    ],
    sections: [
      {
        heading: "Football for tight spaces.",
        body: "TIDI Futsal develops the speed of thought and quality of touch that players need when time and space disappear. Small-sided games reward scanning, combination play and brave decisions under pressure.",
      },
      {
        heading: "Coming soon",
        body: "Futsal session details and booking information will be published on this page. Register your interest or contact the academy for the latest programme news.",
      },
    ],
  },
  {
    slug: "tidi-technical",
    aliases: ["technical"],
    navLabel: "TIDI Technical",
    title: "Master your technique. Elevate your game.",
    kicker: "TIDI Sports Academy / Technical development",
    lead: "Technical football development built around the individual. Refine your first touch, improve ball mastery, develop confidence in possession and strengthen your ability to perform under pressure.",
    crest: "/crests/technical.webp",
    hero: "/photos/technical-hero.webp",
    points: ["Ball Mastery", "Specificity", "Technique acquisition"],
    sections: [
      {
        heading: "The TiDi Technical approach",
        body: "TiDi Technical focuses on developing confident, intelligent and technically capable footballers. Through purposeful practice and individual development, players can refine their fundamental skills, improve decision-making and learn to execute techniques effectively in game situations.",
        points: [
          { title: "01 Ball mastery", body: "Develop close control, coordination and confidence with the ball through purposeful technical practice." },
          { title: "02 First touch and control", body: "Improve receiving techniques, body positioning and the ability to control the ball under pressure." },
          { title: "03 Technical execution", body: "Refine passing, dribbling and striking techniques while developing the confidence to apply them in realistic football situations." },
        ],
      },
      {
        heading: "Train with purpose. Play with intelligence.",
        body: "At TiDi Technical, mastering a skill is only part of becoming a better footballer. We focus on helping players understand when, where and why to use their technical abilities. Our approach combines purposeful practice, game understanding and individual development to help players perform with confidence.",
        points: [
          { title: "01 / Understand — Read the game.", body: "Develop awareness of space, movement and opportunities while improving the ability to recognise situations and make decisions." },
          { title: "02 / Develop — Practise with intent.", body: "Refine technical skills through purposeful repetition, individual feedback and realistic football challenges." },
          { title: "03 / Execute — Perform under pressure.", body: "Develop the confidence and composure to apply technical abilities in competitive and demanding game situations." },
        ],
      },
      {
        heading: "Develop your ability. Define your game.",
        body: "Every footballer has their own playing identity. TiDi Technical supports individual development by helping players build strong technical foundations, refine their abilities and develop the confidence to express themselves on the pitch.",
        points: [
          { title: "01 / Foundation — Build your foundation.", body: "Develop ball mastery, first touch, coordination and fundamental technical skills while building confidence and positive training habits." },
          { title: "02 / Development — Refine your ability.", body: "Improve technical execution through purposeful repetition, individual feedback and challenging football situations." },
          { title: "03 / Progression — Express your game.", body: "Apply technical skills with greater confidence, creativity and intelligence while developing consistency under pressure." },
        ],
      },
    ],
  },
];

export const storeProducts = [
  {
    name: "TIDI 1 Membership (1 player)",
    price: "£250.00",
    was: "£300.00",
    body: "TIDI 1 Monthly Membership is a reoccurring monthly fee that covers the following: TIDIfication (weekly team training sessions).",
  },
  {
    name: "TIDI 1 Membership (2 players)",
    price: "£400.00",
    was: "£480.00",
    body: "TIDI 1 Monthly Membership is a reoccurring monthly fee that covers the following: TIDIfication (weekly team training sessions).",
  },
  {
    name: "TIDI Soccer School",
    price: "£252.00",
    was: "£315.00",
    body: "Weekly Soccer school event for 4-6 year olds.",
  },
  {
    name: "TIDI Technical +",
    price: "£350.00",
    was: "£420.00",
    body: "TIDI Technical monthly membership covers TIDIfication (team training for JPL), TIDI Technical sessions (weekly technical training) and Futsal (booking necessary).",
  },
  {
    name: "Annual Awards Ceremony",
    price: "£60.00",
    was: "",
    image: "/photos/awards.webp",
    body: "TIDI Sports Academy’s third Annual Awards Ceremony at Tudor Barn, Well Hall Pleasance, Well Hall Rd, London SE9 6SZ. The night includes a 3 course meal, the awards ceremony, party and live music, special prizes and raffles. Each ticket is sold separately. Players must be in attendance with an adult.",
  },
];

export function programmeBySlug(slug: string) {
  return programmes.find((programme) => programme.slug === slug || programme.aliases?.includes(slug));
}
