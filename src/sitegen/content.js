// Category knowledge used to write a believable first draft for a business that
// has no website yet. Real business data (name, phone, address, hours) always
// comes from the lead / intake form; only generic copy comes from here.
const GROUPS = {
  food: { match: /restaurant|cafe|fast_food|bakery|food|pastry|confectionery|bar|pub|ice_cream|butcher|deli|coffee/,
    palette: ['#7c2d12', '#ea580c', '#fff7ed'], emoji: '🍽️', noun: 'kitchen',
    tagline: 'Fresh food, warm welcome — every day.',
    services: [['Dine-in', 'Comfortable seating for family and friends.'], ['Takeaway & delivery', 'Order by phone and pick up hot.'], ['Events & banquets', 'Birthdays, weddings and corporate dinners.']],
    cta: 'Reserve a table' },
  beauty: { match: /hairdresser|beauty|cosmetics|barber|nail|spa|massage|tattoo/,
    palette: ['#831843', '#db2777', '#fdf2f8'], emoji: '💇', noun: 'salon',
    tagline: 'Look your best — book your next visit in a minute.',
    services: [['Hair & styling', 'Cuts, colouring and styling by experienced masters.'], ['Nails & care', 'Manicure, pedicure and treatments.'], ['Make-up', 'Everyday, evening and bridal looks.']],
    cta: 'Book an appointment' },
  health: { match: /dentist|clinic|doctors|pharmacy|hospital|optician|medical|veterinary|chemist/,
    palette: ['#0c4a6e', '#0284c7', '#f0f9ff'], emoji: '🩺', noun: 'clinic',
    tagline: 'Professional care close to home.',
    services: [['Consultations', 'Friendly specialists who explain every step.'], ['Diagnostics & treatment', 'Modern equipment and clear pricing.'], ['Follow-up care', 'We stay with you after the visit.']],
    cta: 'Request an appointment' },
  auto: { match: /car|tyres|auto|motorcycle|fuel|garage/,
    palette: ['#1f2937', '#f59e0b', '#f9fafb'], emoji: '🚗', noun: 'workshop',
    tagline: 'Honest service for your car — fast and reliable.',
    services: [['Diagnostics', 'Find the problem before it gets expensive.'], ['Repair & maintenance', 'Oil, brakes, suspension, electrics.'], ['Wash & detailing', 'Make it shine inside and out.']],
    cta: 'Book a service' },
  education: { match: /kindergarten|school|driving_school|college|language|training|tutor|music_school/,
    palette: ['#14532d', '#16a34a', '#f0fdf4'], emoji: '🎓', noun: 'centre',
    tagline: 'Learning that opens doors.',
    services: [['Courses', 'Groups and individual lessons for every level.'], ['Experienced teachers', 'Patient, qualified and caring.'], ['Flexible schedule', 'Morning, afternoon and weekend groups.']],
    cta: 'Sign up for a trial lesson' },
  retail: { match: /shop|clothes|shoes|supermarket|convenience|electronics|furniture|mobile_phone|florist|gift|jewelry|books|hardware|boutique|cosmetics|toys|sports/,
    palette: ['#312e81', '#6366f1', '#eef2ff'], emoji: '🛍️', noun: 'store',
    tagline: 'Quality products at fair prices — come and see.',
    services: [['Wide selection', 'New arrivals every week.'], ['Friendly advice', 'We help you choose the right thing.'], ['Order by phone', 'Call ahead and we will reserve it for you.']],
    cta: 'Ask about a product' },
  services: { match: /.*/,
    palette: ['#134e4a', '#0d9488', '#f0fdfa'], emoji: '⭐', noun: 'team',
    tagline: 'Reliable local service you can count on.',
    services: [['Consultation', 'Tell us what you need — we answer the same day.'], ['Professional work', 'Experienced team and quality materials.'], ['Fair pricing', 'Clear quotes, no surprises.']],
    cta: 'Get a free quote' }
};

export function profileFor(category = '') {
  const c = String(category).toLowerCase();
  for (const [key, g] of Object.entries(GROUPS)) if (key !== 'services' && g.match.test(c)) return { key, ...g };
  return { key: 'services', ...GROUPS.services };
}

export function prettyCategory(cat = '') {
  return String(cat).replace(/^(shop|amenity|craft|office|tourism|healthcare|leisure)[:=]/, '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) || 'Local business';
}
