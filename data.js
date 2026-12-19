/*
 * Hillora Tales Vagamon — site content.
 * Update stays, rates and contact details here; the page renders from this file.
 * Stay photos are WebP files in assets/stays/ (each with a smaller "-sm" copy for phones), a Google Drive
 * file ID (shared as "Anyone with the link can view") or an uploaded file.
 */
window.HILLORA = {
  whatsapp: "919846796773",
  phoneDisplay: "+91 98467 96773",

  // Indicative rates (per unit, per night). The team confirms the final rate on WhatsApp.
  rates: {
    weekday: 4500,
    weekend: 5200, // Friday & Saturday nights, and holidays
    extraGuest: 900, // per person, subject to confirmation
  },

  checkIn: "2:00 PM",

  // Scenic gallery (local files in assets/vagamon/). "wide" tiles span two columns, "tall" span two rows.
  // Videos: give "video" (an .mp4 under 25 MB) and "src" (a poster image). They play muted on a loop in the
  // grid and with controls in the full-screen viewer. Photos: give "src" only.
  scenery: [
    { video: "assets/vagamon/video/vagamon-meadows-drone.mp4", src: "assets/vagamon/video/vagamon-meadows-drone.jpg", shape: "tall", caption: "Flying over the Vagamon meadows" },
    { video: "assets/vagamon/video/hillora-aerial-drone.mp4", src: "assets/vagamon/video/hillora-aerial-drone.jpg", shape: "tall", caption: "Hillora Tales on the hillside" },
    { video: "assets/vagamon/video/hillora-pool-drone.mp4", src: "assets/vagamon/video/hillora-pool-drone.jpg", shape: "tall", caption: "The pool and play area" },
    { src: "assets/vagamon/hillora-aerial-overview.jpg", shape: "wide", caption: "The resort from above" },
    { src: "assets/vagamon/hillora-pool-topdown.jpg", shape: "wide", caption: "Pool, lawn and play area" },
  ],

  stays: [
    {
      id: "amrutham",
      name: "Amrutham Villa",
      type: "Villa",
      tagline: "Independent 3-bedroom villa",
      description:
        "Independent 3-bedroom villa featuring a living area, balcony with bar counter, and dining room.",
      story:
        "Made for big families and old friends: a spacious living hall, a long dining table and a balcony bar for long talks after dark.",
      bedrooms: 3,
      adults: 6,
      children: 6,
      pool: true,
      amenities: [
        "🛋️ Hall / Living area",
        "🍽️ Dining area",
        "🌿 Balcony",
        "🏊 Swimming pool",
        "🍽️ Restaurant",
        "🔥 BBQ & campfire",
        "🍳 Complimentary breakfast",
        "🛝 Kids play area",
      ],
      photos: [
        "/assets/stays/amrutham-1.webp",
        "/assets/stays/amrutham-2.webp",
        "/assets/stays/amrutham-3.webp",
        "/assets/stays/amrutham-4.webp",
      ],
    },
    {
      id: "aranyam",
      name: "Aranyam Villa",
      type: "Villa",
      tagline: "Independent 3-bedroom villa",
      description:
        "Independent 3-bedroom villa featuring a living area, sofa-cum-bed, and balcony with bar counter.",
      story:
        "'Aranyam' means forest. Watch the valley from your balcony, raise a glass at the bar counter, and fit the whole gang in.",
      bedrooms: 3,
      adults: 8,
      children: 8,
      childrenNote: "Children's capacity is confirmed by our team",
      pool: true,
      amenities: [
        "🌄 Valley view balcony",
        "🍹 Bar counter",
        "🛏️ King-size sofa-cum-bed",
        "🏊 Swimming pool",
        "🍽️ Restaurant",
        "🔥 BBQ & campfire",
        "🍳 Complimentary breakfast",
        "🛝 Kids play area",
      ],
      photos: [
        "/assets/stays/aranyam-1.webp",
        "/assets/stays/aranyam-2.webp",
        "/assets/stays/aranyam-3.webp",
        "/assets/stays/aranyam-4.webp",
      ],
    },
    {
      id: "cleopatra",
      name: "Cleopatra",
      type: "A-frame Cottage",
      tagline: "A-frame cottage with a glass balcony",
      description:
        "A-frame cottage featuring 2 separate rooms, an enclosed glass balcony, and mountain and valley views.",
      story:
        "Our most photographed stay. Sip your morning chai in the glass balcony while the clouds roll across the mountains.",
      bedrooms: 2,
      adults: 4,
      children: 4,
      pool: true,
      amenities: [
        "🏊 Swimming pool",
        "🍽️ Restaurant",
        "🔥 BBQ & campfire",
        "🍳 Complimentary breakfast",
        "🛝 Kids play area",
        "🚙 Jeep trekking & sightseeing",
      ],
      photos: [
        "/assets/stays/cleopatra-1.webp",
        "/assets/stays/cleopatra-2.webp",
        "/assets/stays/cleopatra-3.webp",
        "/assets/stays/cleopatra-4.webp",
      ],
    },
    {
      id: "pooldeck",
      name: "The Pool Deck",
      type: "Apartment",
      tagline: "2-bedroom apartment by the pool",
      description:
        "2-bedroom apartment offering pool, meadow, mountain, and valley views.",
      story:
        "Step out to the pool, look past the meadow to the mountains, and let the day take its time.",
      bedrooms: 2,
      adults: 4,
      children: 4,
      pool: true,
      amenities: [
        "🏊 Swimming pool",
        "🍽️ Restaurant",
        "🔥 BBQ & campfire",
        "🍳 Complimentary breakfast",
        "🛝 Kids play area",
        "🚙 Jeep trekking & sightseeing",
      ],
      photos: [
        "/assets/stays/pooldeck-1.webp",
        "/assets/stays/pooldeck-2.webp",
        "/assets/stays/pooldeck-3.webp",
        "/assets/stays/pooldeck-4.webp",
      ],
    },
  ],
};
