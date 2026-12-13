// The Learn products Sheriff set out by hand (Dec 2026 design), added to
// Admin > Learn once so the founder can edit them there. Each one is added
// only if no resource has its id yet, and only on the first run (a marker
// is saved), so nothing she changes or removes comes back.
// The three older books keep their ids, so earlier purchases and their PDFs
// carry over.
const LearnResource = require("../MODELS/LearnResource");

const STARTERS = [
  {
    "slug": "what-do-i-say",
    "title": "What Do I Say?",
    "subtitle": "120 everyday, social, personal and professional communication situations, with practical expressions to help you navigate each one.",
    "format": "template",
    "placements": [
      "featured"
    ],
    "priceNGN": 14900,
    "priceUSD": 14.9,
    "discountPct": 20,
    "saleNGN": 11900,
    "saleUSD": 11.9,
    "descriptionHtml": "<p>You know what you want to say. But sometimes, finding the actual words to say it is the difficult part.</p><p>Maybe you struggle to respond in certain situations. Perhaps you know what you mean but can't quite put it into words. Or you find yourself searching for expressions that communicate your thoughts more accurately.</p><p><font size=\"5\"><b>What Do I Say? was created to help you navigate those moments.</b></font></p><p>Inside, you'll find 120 everyday, social, personal and professional communication situations, alongside practical expressions you can learn, adapt and use in real conversations.</p>",
    "forYou": [
      "Know what you mean but struggle to find the right words.",
      "Overthink how to respond in certain situations.",
      "Want to communicate your thoughts more clearly.",
      "Need practical expressions for everyday and professional interactions."
    ],
    "notForYou": [
      "You're looking for a magic formula that will instantly make you an excellent communicator.",
      "You want to memorise fancy words without understanding how to use them.",
      "You're unwilling to practise and apply what you learn in real conversations.",
      "You expect a book to do the work of developing your communication skills for you."
    ],
    "closingHtml": "<p><font size=\"6\"><b>Ready to find the words?</b></font></p><p>If you're ready to stop struggling to express what you mean, expand your range of expressions and approach everyday conversations with more ease, this is a good place to start.</p><p><font size=\"5\"><b>Give yourself the words. Then give yourself the opportunity to use them.</b></font></p>",
    "status": "published",
    "order": 0
  },
  {
    "slug": "audit-how-you-communicate",
    "title": "Audit How You Communicate",
    "subtitle": "Identify and rank your biggest communication struggles.",
    "format": "workbook",
    "placements": [
      "explore"
    ],
    "priceNGN": 0,
    "priceUSD": 0,
    "status": "published",
    "order": 1
  },
  {
    "slug": "not-bad-at-speaking",
    "title": "You’re Not Bad at Speaking",
    "subtitle": "Organise your thoughts and express your ideas clearly.",
    "format": "guide",
    "placements": [
      "explore"
    ],
    "priceNGN": 9900,
    "priceUSD": 9.9,
    "discountPct": 20,
    "saleNGN": 7900,
    "saleUSD": 7.9,
    "descriptionHtml": "<p>A practical, mentor-like guide to help you work through your speaking struggles, express your thoughts clearly and become a more confident communicator.</p>",
    "status": "published",
    "order": 2
  },
  {
    "slug": "word-playbook",
    "title": "Word Playbook",
    "subtitle": "Build your vocabulary and use words naturally.",
    "format": "guide",
    "placements": [
      "explore"
    ],
    "priceNGN": 7900,
    "priceUSD": 7.9,
    "discountPct": 20,
    "saleNGN": 6300,
    "saleUSD": 6.3,
    "descriptionHtml": "<p>500 carefully selected words to help you find the right words &amp; express yourself with greater precision &amp; clarity.</p>",
    "status": "published",
    "order": 3
  },
  {
    "slug": "grammar-playbook",
    "title": "Grammar Playbook",
    "subtitle": "Improve your grammar and sentence construction.",
    "format": "guide",
    "placements": [
      "explore"
    ],
    "priceNGN": 4900,
    "priceUSD": 4.9,
    "discountPct": 20,
    "saleNGN": 3900,
    "saleUSD": 3.9,
    "descriptionHtml": "<p>Understand how English works, construct better sentences and express yourself correctly.</p>",
    "status": "published",
    "order": 4
  },
  {
    "slug": "the-complete-collection",
    "title": "The Complete Collection",
    "subtitle": "Everything you need to work on different areas of your communication.",
    "placements": [
      "collections"
    ],
    "includes": [
      "what-do-i-say",
      "not-bad-at-speaking",
      "word-playbook",
      "grammar-playbook"
    ],
    "priceNGN": 37600,
    "priceUSD": 37.6,
    "discountPct": 20,
    "saleNGN": 29900,
    "saleUSD": 29.9,
    "status": "published",
    "order": 5
  },
  {
    "slug": "words-and-grammar",
    "title": "Words & Grammar",
    "subtitle": "For better word choice and sentence construction.",
    "placements": [
      "savemoney"
    ],
    "includes": [
      "word-playbook",
      "grammar-playbook"
    ],
    "priceNGN": 12800,
    "priceUSD": 12.8,
    "discountPct": 7,
    "saleNGN": 11900,
    "saleUSD": 11.9,
    "status": "published",
    "order": 6
  },
  {
    "slug": "speak-and-express",
    "title": "Speak & Express",
    "subtitle": "For organising your thoughts and expressing yourself clearly.",
    "placements": [
      "savemoney"
    ],
    "includes": [
      "not-bad-at-speaking",
      "what-do-i-say"
    ],
    "priceNGN": 24800,
    "priceUSD": 24.8,
    "discountPct": 12,
    "saleNGN": 21900,
    "saleUSD": 21.9,
    "status": "published",
    "order": 7
  }
];

const MARKER = { _id: "learn-starters-2026-12" };

async function seedLearnResources() {
  try {
    const markers = LearnResource.db.collection("learnseeds");
    if (await markers.findOne(MARKER)) return;
    const existing = new Set((await LearnResource.find({}, { slug: 1 }).lean()).map((r) => r.slug));
    const missing = STARTERS.filter((r) => !existing.has(r.slug));
    if (missing.length) await LearnResource.insertMany(missing, { ordered: false });
    await markers.updateOne(MARKER, { $set: { at: new Date(), added: missing.map((r) => r.slug) } }, { upsert: true });
    console.log(`Learn: added ${missing.length} starting products to Admin > Learn.`);
  } catch (err) {
    console.error("Learn starting products failed:", err.message);
  }
}

module.exports = { seedLearnResources, STARTERS };
