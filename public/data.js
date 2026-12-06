const runtimeConfig = typeof window !== "undefined" ? window.NorthbridgeRuntimeConfig || {} : {};

const northbridgeData = {
  storageKeys: {
    talent: "northbridge-talent-v1",
    requests: "northbridge-requests-v1",
    wallets: "northbridge-crypto-wallets-v1"
  },
  managementEmail: runtimeConfig.managementEmail || "management@example.com",
  placeholderImage: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=900&q=80",
  initialTalent: [
    {
      id: "nia-sol", name: "Nia Sol", category: "Music", role: "Singer · songwriter", location: "New York, NY",
      image: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=900&q=85",
      bio: "A voice that makes a room feel like home. Nia brings soul, honest stories and a little sunshine wherever she goes.",
      services: ["show", "meet", "fan", "foundation"], foundation: "The Sol Circle — creative workshops for young women."
    },
    {
      id: "kairo-james", name: "Kairo James", category: "Music", role: "Recording artist", location: "Los Angeles, CA",
      image: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=900&q=85",
      bio: "Restless rhythms and thoughtful lyrics. Kairo turns everyday moments into something worth listening to twice.",
      services: ["show", "meet", "fan"], foundation: ""
    },
    {
      id: "zara-belle", name: "Zara Belle", category: "Film", role: "Actor · producer", location: "London, UK",
      image: "https://images.unsplash.com/photo-1531123897727-8f129e1688ce?auto=format&fit=crop&w=900&q=85",
      bio: "A storyteller on screen and off. Zara is drawn to the stories that bring people closer together.",
      services: ["show", "meet", "fan", "foundation"], foundation: "Belle Futures — books and safe spaces for every child."
    },
    {
      id: "milo-raye", name: "Milo Raye", category: "Culture", role: "Creative · host", location: "Austin, TX",
      image: "https://images.unsplash.com/photo-1501196354995-cbb51c65aaea?auto=format&fit=crop&w=900&q=85",
      bio: "Curious by nature, community-minded by choice. Milo makes culture feel like a conversation you're already part of.",
      services: ["show", "meet", "fan"], foundation: ""
    },
    {
      id: "tomi-vale", name: "Tomi Vale", category: "Music", role: "Singer · performer", location: "Atlanta, GA",
      image: "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=900&q=85",
      bio: "Big melodies, bigger heart. Tomi's live shows are made for singing along with someone you love.",
      services: ["show", "meet", "fan"], foundation: ""
    },
    {
      id: "juno-gray", name: "Juno Gray", category: "Film", role: "Actor · director", location: "Chicago, IL",
      image: "https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?auto=format&fit=crop&w=900&q=85",
      bio: "Juno believes the best stories leave the door open for someone new to walk in.",
      services: ["show", "meet", "fan"], foundation: ""
    }
  ],
  services: {
    show: { title: "Book for a show", description: "Bring your occasion to life with a personal appearance.", price: 25000 },
    meet: { title: "Meet & greet", description: "A little face time, a good conversation, a memory to keep.", price: 450 },
    fan: { title: "Get a fan card", description: "A little something to celebrate the person you love.", price: 15 },
    foundation: { title: "Support the foundation", description: "Your contribution goes towards the work they're building.", price: 0 }
  }
};

if (typeof window !== "undefined") window.NorthbridgeData = northbridgeData;
if (typeof module !== "undefined" && module.exports) module.exports = northbridgeData;
