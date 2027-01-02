import type { Category } from '@/types/expense.types'

// What everyday words, shops and brands usually mean, in English, Bangla and
// Banglish. It only answers when the user's own past entries can't, and it
// never names a category the user doesn't have: each topic lists the kinds of
// category it belongs in, best first, and the first one the user has is used.

type NamedCategory = Pick<Category, 'id' | 'name' | 'type'> & { main_group?: string }

interface Topic {
  type: 'Expense' | 'Income'
  // 3 = says what it is wherever it stands ("hospital to home rickshaw"),
  // 1 = only when nothing else is known ("milk" in "milk tea")
  weight: 1 | 2 | 3
  goesIn: RegExp[]
  words: string
}

const FOOD = /^(food|meals?|eating)\b/i
const EATING_OUT = /restaurant|dining|eating out|take ?away|fast ?food/i
const GROCERIES = /grocer|bazar|bazaar|supermarket/i
const SNACKS = /snack|snak|dessert|sweet|treat/i
const SHOPPING = /shopping/i
const HOME = /household|home suppl|cleaning/i
const CARE = /personal care|grooming|self.?care/i
const LOOKS = /toiletr|beauty|cosmetic/i
const ENTERTAINMENT = /entertain|movie|leisure|\bfun\b/i
const RIDES = /uber|pathao|taxi|ride|\bcab\b/i
const TRANSIT = /public transport|transit|commut/i
const TRANSPORT = /^(other )?transport/i
const TRAVEL = /travel|trip|holiday|vacation|tour/i
const UTILITIES = /utilit/i

const TOPICS: Topic[] = [
  // ── Getting around ──
  { type: 'Expense', weight: 3, goesIn: [RIDES, TRANSPORT],
    words: 'careem, ola cab, rapido, grab car, didi, uber, pathao, obhai, indrive, in drive, lyft, bolt ride, grab ride, taxi, cab, ride share, rideshare, উবার, পাঠাও, ট্যাক্সি' },
  { type: 'Expense', weight: 3, goesIn: [/rick?sha/i, TRANSIT, TRANSPORT, RIDES],
    words: 'rickshaw, ricksha, riksha, rikshaw, riksa, rickshaw vara, রিকশা, রিক্সা, রিকসা' },
  { type: 'Expense', weight: 3, goesIn: [/\bcng\b|auto.?rick/i, TRANSPORT, RIDES, TRANSIT],
    words: 'cng, auto rickshaw, সিএনজি, অটো' },
  { type: 'Expense', weight: 3, goesIn: [/^bus\b|\bbus fare/i, TRANSIT, TRANSPORT],
    words: 'bus, bus fare, leguna, বাস, লেগুনা' },
  { type: 'Expense', weight: 3, goesIn: [/^(metro|train|rail)/i, TRANSIT, TRANSPORT, TRAVEL],
    words: 'oyster card, oyster, ez link, rapid kl, presto card, metro rail, metrorail, metro, metro card, train, subway, tube, mrt, railway, ট্রেন, মেট্রো, মেট্রোরেল' },
  { type: 'Expense', weight: 2, goesIn: [/fuel|petrol|diesel/i, /^gas$/i, TRANSPORT],
    words: 'fuel, petrol, octane, diesel, gas station, petrol pump, shell station, অকটেন, পেট্রোল, ডিজেল' },
  { type: 'Expense', weight: 2, goesIn: [/\bcar\b|vehicle|\bbike\b|parking/i, /fuel/i, TRANSPORT],
    words: 'car service, car servicing, car wash, bike service, bike servicing, parking, toll, tyre, mobil change' },
  // "Auto" is a rickshaw only for people who have a category for one
  { type: 'Expense', weight: 1, goesIn: [/auto.?rick|\bcng\b/i, /rick?sha/i], words: 'auto' },
  { type: 'Expense', weight: 2, goesIn: [/\bvisa\b|immigration/i, TRAVEL],
    words: 'visa fee, visa renewal, visa application, residence permit, emirates id, iqama, iqama renewal, passport renewal, passport fee, attestation' },
  { type: 'Expense', weight: 2, goesIn: [TRAVEL],
    words: 'flight, air ticket, plane ticket, airfare, hotel, resort, hostel, airbnb, booking com, launch ticket, '
      + 'launch vara, cox s bazar, coxs bazar, cox bazar, biman, us bangla, tour, হোটেল, বিমান, লঞ্চ' },

  // ── Eating and drinking ──
  { type: 'Expense', weight: 2, goesIn: [FOOD, EATING_OUT],
    words: 'breakfast, lunch, dinner, brunch, meal, supper, iftar, sehri, sahri, khabar, khaowa, nasta, nashta, tiffin, canteen, '
      + 'খাবার, খাওয়া, নাস্তা, নাশতা, লাঞ্চ, ডিনার, ইফতার, সেহরি, ভাত' },
  { type: 'Expense', weight: 2, goesIn: [EATING_OUT, FOOD],
    words: 'restaurant, resturant, kfc, pizza, pizza hut, dominos, burger, burger king, mcdonalds, mcdonald s, subway sandwich, '
      + 'chicken burger, beef burger, chicken fry, fried chicken, chicken roll, chicken biryani, sultans dine, sultan s dine, kacchi, kacchi bhai, '
      + 'biryani, biriyani, tehari, grill, shawarma, kebab, kabab, sushi, noodles, pasta, buffet, takeaway, takeout, food delivery, '
      + 'talabat, hungerstation, noon food, menulog, skip the dishes, skipthedishes, grab food, grabfood, foodpanda, food panda, pathao food, foodi, uber eats, deliveroo, just eat, doordash, grubhub, zomato, swiggy, '
      + 'chillox, madchef, momo, ramen, tacos, sandwich, bfc, রেস্টুরেন্ট, বিরিয়ানি, কাচ্চি, বার্গার, পিজা, পিৎজা' },
  { type: 'Expense', weight: 2, goesIn: [/coffee|\btea\b|caf[eé]/i, SNACKS, FOOD, EATING_OUT],
    words: 'coffee, cafe, café, tea, cha, latte, cappuccino, espresso, americano, mocha, milk tea, bubble tea, starbucks, north end, '
      + 'gloria jeans, gloria jean s, crimson cup, costa, nescafe, coffee shop, চা, কফি' },
  { type: 'Expense', weight: 2, goesIn: [SNACKS, FOOD, GROCERIES],
    words: 'snacks, snack, chips, chocolate, chocolates, ice cream, icecream, cake, pastry, donut, dessert, sweets, mishti, doi, '
      + 'fuchka, fuska, chotpoti, jhalmuri, singara, samosa, puri, coke, cola, pepsi, soft drink, juice, candy, treat, '
      + 'মিষ্টি, আইসক্রিম, চকলেট, চিপস, ফুচকা, চটপটি, ঝালমুড়ি, সিঙ্গারা, কেক' },
  { type: 'Expense', weight: 2, goesIn: [/fruit/i, GROCERIES, FOOD],
    words: 'fruit, fruits, mango, mangoes, banana, apple fruit, apples, orange, oranges, grapes, watermelon, litchi, jackfruit, guava, '
      + 'papaya, dates, khejur, kola, aam, ফল, আম, কলা, আপেল, কমলা, আঙুর, তরমুজ, লিচু, খেজুর' },
  { type: 'Expense', weight: 2, goesIn: [/dry food/i, GROCERIES, SNACKS, FOOD],
    words: 'dry food, biscuit, biscuits, cookies, muri, chanachur, nuts, cashew, বিস্কুট, মুড়ি, চানাচুর, বাদাম' },
  { type: 'Expense', weight: 1, goesIn: [/chicken|poultry|meat/i, GROCERIES, FOOD], words: 'chicken, murgi, মুরগি, মুরগী' },
  { type: 'Expense', weight: 2, goesIn: [GROCERIES, FOOD],
    words: 'grocery, groceries, grocary, bazar, bazaar, kacha bazar, kachabazar, supermarket, super market, superstore, super shop, '
      + 'shwapno, swapno, meena bazar, agora, chaldal, unimart, daily shopping, tesco, lidl, aldi, sainsburys, sainsbury s, asda, morrisons, '
      + 'bigbasket, blinkit, zepto, dmart, imtiaz, kroger, safeway, loblaws, no frills, coles, woolworths, fairprice, ntuc, 99 speedmart, lotus s, lulu hypermarket, lulu, ica, willys, hemkop, waitrose, kaufland, walmart, costco, trader joe s, whole foods, carrefour, rewe, edeka, big bazaar, water bottle, mineral water, '
      + 'বাজার, কাঁচাবাজার, মুদি, স্বপ্ন, মীনা বাজার, চালডাল' },
  { type: 'Expense', weight: 1, goesIn: [GROCERIES, FOOD],
    words: 'rice, chal, oil, tel, dal, lentils, egg, eggs, dim, milk, dudh, sugar, chini, salt, lobon, flour, atta, moyda, bread, butter, '
      + 'cheese, yogurt, potato, potatoes, alu, onion, onions, peyaj, piyaj, garlic, ginger, tomato, vegetable, vegetables, sobji, shobji, '
      + 'fish, mach, beef, mutton, meat, mangsho, spices, moshla, water, pani, চাল, তেল, ডাল, ডিম, দুধ, চিনি, লবণ, আটা, ময়দা, রুটি, আলু, '
      + 'পেঁয়াজ, রসুন, আদা, সবজি, মাছ, মাংস, গরু, মসলা, পানি' },

  // ── Bills and home ──
  { type: 'Expense', weight: 2, goesIn: [/phone|mobile|recharge/i, UTILITIES],
    words: 'jio, zong, ufone, singtel, etisalat, telstra, t mobile, verizon, phone bill, mobile bill, recharge, mobile recharge, flexiload, flexi load, flexi, mobile load, top up, topup, sim, sim top up, '
      + 'minute pack, mb pack, gb pack, internet pack, data pack, mobile data, grameenphone, gp, robi, airtel, banglalink, teletalk, vodafone, '
      + 'রিচার্জ, ফ্লেক্সিলোড, মোবাইল বিল, ফোন বিল, জিপি, রবি' },
  { type: 'Expense', weight: 2, goesIn: [/internet|wi.?fi|broadband/i, UTILITIES],
    words: 'internet, internet bill, wifi, wi fi, broadband, router bill, net bill, isp, ইন্টারনেট, ওয়াইফাই, নেট বিল' },
  { type: 'Expense', weight: 2, goesIn: [/electric|power/i, UTILITIES],
    words: 'dewa, k electric, lesco, tnb, tneb, hydro bill, electricity, electric bill, electricity bill, current bill, power bill, biddut, bidyut, desco, dpdc, palli bidyut, prepaid meter, '
      + 'meter recharge, বিদ্যুৎ, কারেন্ট, কারেন্ট বিল, ডেসকো' },
  { type: 'Expense', weight: 2, goesIn: [/\bgas\b|cylinder/i, /\bwater\b/i, UTILITIES, HOME],
    words: 'gas bill, titas, gas cylinder, lpg, cylinder, গ্যাস বিল, সিলিন্ডার' },
  { type: 'Expense', weight: 2, goesIn: [/\bwater\b/i, UTILITIES], words: 'water bill, wasa, pani bill, পানির বিল, ওয়াসা' },
  // "Gas" alone is a cylinder in Dhaka and petrol in Texas; the user's own list says which
  { type: 'Expense', weight: 1, goesIn: [/^gas\b/i, /fuel/i, /\bgas\b/i, UTILITIES], words: 'gas, গ্যাস' },
  { type: 'Expense', weight: 3, goesIn: [/\brent\b/i, /housing/i],
    words: 'rent, house rent, home rent, flat rent, room rent, mess rent, seat rent, basha vara, bashar vara, basha bhara, bashar bhara, '
      + 'bari vara, barir vara, বাসা ভাড়া, বাসার ভাড়া, বাড়ি ভাড়া, ঘর ভাড়া, মেস ভাড়া, service charge, mortgage' },
  { type: 'Expense', weight: 3, goesIn: [/council/i, /^tax/i, /\brent\b|housing/i], words: 'council tax' },
  { type: 'Expense', weight: 2, goesIn: [/house ?help|maid|domestic/i, HOME],
    words: 'bua, bua salary, bua beton, maid, maid salary, house help, cook salary, driver salary, darwan, বুয়া' },
  { type: 'Expense', weight: 2, goesIn: [HOME, /^home$/i, SHOPPING],
    words: 'detergent, dish wash, dishwash, harpic, vim, tissue, toilet paper, cleaning, cleaner, mosquito, aerosol, bulb, light bulb, bucket, '
      + 'broom, plumber, electrician, repair, furniture, mattress, bedsheet, '
      + 'pillow, curtain, kitchen, ikea, টিস্যু, ডিটারজেন্ট' },
  { type: 'Expense', weight: 2, goesIn: [/laundry/i, HOME, CARE, LOOKS], words: 'laundry, dry clean, dry cleaning, dhopa, ironing, istri, লন্ড্রি, ইস্ত্রি' },

  // ── Health, learning, looks ──
  { type: 'Expense', weight: 2, goesIn: [/medic|health|pharma|doctor/i],
    words: 'medicine, medicines, oshudh, osudh, oshud, osud, pharmacy, doctor, dr visit, dentist, dental, clinic, xray, x ray, blood test, '
      + 'lab test, checkup, surgery, vaccine, prescription, napa, paracetamol, seclo, vitamin, vitamins, lazz pharma, arogga, medeasy, cvs, '
      + 'walgreens, ঔষধ, ওষুধ, ডাক্তার, ফার্মেসি, চিকিৎসা' },
  { type: 'Expense', weight: 1, goesIn: [/medic|health|pharma|doctor/i], words: 'hospital, test report, হাসপাতাল' },
  { type: 'Expense', weight: 2, goesIn: [/educat|school|study|tuition|learn/i],
    words: 'tuition, tuition fee, tuition fees, semester fee, exam fee, admission fee, school fee, school fees, college fee, course, '
      + 'udemy, coursera, book, books, textbook, textbooks, notebook, khata, kolom, pen, pencil, stationery, photocopy, print, printing, '
      + 'coaching, tutor, library, rokomari, বই, খাতা, কলম, টিউশন, কোচিং, ফটোকপি' },
  { type: 'Expense', weight: 2, goesIn: [/\bgym\b|fitness|\bsport/i, CARE, LOOKS, /health/i, ENTERTAINMENT],
    words: 'gym, gym membership, fitness, yoga, protein powder, turf, জিম' },
  { type: 'Expense', weight: 2, goesIn: [CARE, LOOKS, HOME, SHOPPING],
    words: 'haircut, hair cut, chul kata, salon, saloon, barber, beard trim, parlour, parlor, spa, shampoo, soap, shaban, toothpaste, toothbrush, face wash, '
      + 'facewash, lotion, sunscreen, skincare, skin care, makeup, lipstick, razor, shaving, sanitary pad, sanitary napkin, deodorant, '
      + 'hair oil, চুল কাটা, সেলুন, পার্লার, শ্যাম্পু, সাবান' },
  { type: 'Expense', weight: 2, goesIn: [/fragrance|perfume/i, CARE, LOOKS, SHOPPING], words: 'perfume, attar, ator, cologne, body spray, fragrance, আতর, পারফিউম' },

  // ── Shopping and fun ──
  { type: 'Expense', weight: 2, goesIn: [/cloth|apparel|fashion|wear/i, SHOPPING],
    words: 'clothes, clothing, shirt, t shirt, tshirt, pant, pants, jeans, trouser, dress, saree, sari, panjabi, punjabi, kurti, salwar, lungi, '
      + 'hijab, jacket, hoodie, sweater, shoe, shoes, sneakers, sandal, sandals, juta, socks, belt, tailor, tailoring, aarong, yellow, '
      + 'sailor, richman, infinity, bata, apex, lotto, zara, h m, uniqlo, nike, adidas, primark, জামা, শার্ট, প্যান্ট, পাঞ্জাবি, শাড়ি, জুতা, কাপড়' },
  { type: 'Expense', weight: 2, goesIn: [/electronic|gadget|\btech\b/i, SHOPPING],
    words: 'phone case, phone cover, charger, earphone, earphones, headphone, headphones, earbuds, airpods, laptop, keyboard, mouse, monitor, '
      + 'power bank, usb cable, router, smartwatch, tablet, iphone, star tech, startech, ryans, চার্জার, হেডফোন' },
  { type: 'Expense', weight: 1, goesIn: [/electronic|gadget|\btech\b/i, SHOPPING], words: 'phone, mobile, watch, tv, fridge, মোবাইল, ফোন' },
  { type: 'Expense', weight: 2, goesIn: [SHOPPING], words: 'daraz, amazon, ebay, aliexpress, temu, shein, evaly, shopping, bag, backpack, wallet purse, toy, toys, শপিং, ব্যাগ' },
  { type: 'Expense', weight: 2, goesIn: [/subscri/i, ENTERTAINMENT],
    words: 'netflix, spotify, youtube premium, amazon prime, prime video, disney, disney plus, hoichoi, chorki, bongo, icloud, google one, '
      + 'chatgpt, chatgpt plus, claude pro, github, canva, subscription, subscriptions, domain renewal, hosting' },
  { type: 'Expense', weight: 2, goesIn: [ENTERTAINMENT],
    words: 'movie, movies, cinema, cineplex, star cineplex, blockbuster cinemas, concert, game, games, gaming, steam, playstation, museum, '
      + 'park ticket, fantasy kingdom, zoo, bowling, theatre, সিনেমা, মুভি, খেলা' },

  // ── People, giving, charges ──
  { type: 'Expense', weight: 2, goesIn: [/donat|charit|zakat|sadaq/i, /giving/i],
    words: 'donation, donate, charity, zakat, jakat, sadaqah, sadaka, sodka, fitra, mosque, masjid, qurbani, beggar, দান, যাকাত, সদকা, মসজিদ, ফিতরা' },
  { type: 'Expense', weight: 2, goesIn: [/^gifts?\b/i, /giving/i, SHOPPING],
    words: 'gift, gifts, birthday gift, wedding gift, present, salami, eidi, flowers, উপহার, গিফট, সালামি' },
  { type: 'Expense', weight: 2, goesIn: [/family|parents/i, /giving/i],
    words: 'sent to parents, sent parents, money to mom, money to dad, money to ammu, money to abbu, money to parents, money to family, sent home, money home, sent to family, sent to home, sent to mom, sent to dad, sent to ammu, sent to abbu, '
      + 'remittance, pocket money, ammu ke, abbu ke, আম্মুকে, আব্বুকে, মাকে, বাবাকে' },
  { type: 'Expense', weight: 1, goesIn: [/family|parents/i], words: 'parents, family' },
  { type: 'Expense', weight: 3, goesIn: [/cash ?out/i, /\b(fee|charge)s?\b/i],
    words: 'cash out charge, cashout charge, cash out fee, cashout fee, cash out, cashout, ক্যাশ আউট, ক্যাশআউট' },
  { type: 'Expense', weight: 2, goesIn: [/\bbank\b.*\bfee|\bfees?\b|bank charge/i, /cash ?out|charge/i],
    words: 'transfer fee, transfer charge, send money charge, bank fee, bank charge, atm fee, atm charge, card fee, annual fee, wire fee, '
      + 'bkash charge, nagad charge, rocket charge' },
  { type: 'Expense', weight: 2, goesIn: [/insurance/i], words: 'insurance, insurance premium, health insurance, car insurance, premium payment' },
  { type: 'Expense', weight: 2, goesIn: [/\bpets?\b/i], words: 'pet, cat food, dog food, litter, vet' },
  { type: 'Expense', weight: 2, goesIn: [/child|\bkids?\b|baby/i], words: 'diaper, diapers, baby food, formula milk, daycare' },

  // ── Income ──
  { type: 'Income', weight: 2, goesIn: [/salary|wage|paycheck/i],
    words: 'salary, sallary, wage, wages, paycheck, payroll, bonus, eid bonus, overtime, beton, বেতন, বোনাস' },
  { type: 'Income', weight: 2, goesIn: [/freelanc|side|tuition|tutor/i, /business/i],
    words: 'freelance, freelancing, upwork, fiverr, payoneer, client, project payment, gig, commission, tuition, tutoring, ফ্রিল্যান্স, টিউশনি' },
  { type: 'Income', weight: 2, goesIn: [/business|sales/i], words: 'business, sales, sold, shop income, profit, ব্যবসা, বিক্রি' },
  { type: 'Income', weight: 3, goesIn: [/refund|reimburs|cash ?back/i], words: 'refund, refunded, reimbursement, cashback, cash back, returned money, রিফান্ড' },
  { type: 'Income', weight: 2, goesIn: [/scholar|stipend/i, /educat/i], words: 'scholarship, stipend, fellowship, বৃত্তি' },
  { type: 'Income', weight: 2, goesIn: [/gift/i], words: 'gift, eid salami, salami, eidi, birthday money, present, উপহার, সালামি' },
  { type: 'Income', weight: 2, goesIn: [/family support/i], words: 'from parents, from family, from home, from dad, from mom, from abbu, from ammu, pocket money, allowance' },
  { type: 'Income', weight: 2, goesIn: [/interest|dividend|invest/i], words: 'interest, dividend, fdr profit, dps, মুনাফা' },
]

/** Words in the order they were written, lower case, Bangla included. */
export function noteTokens(text: string): string[] {
  return text.toLowerCase().normalize('NFC').split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)
}

const BANGLA = /[\u0980-\u09ff]/
// "রিকশায়", "বাসের", "ডাক্তারকে". Listed in full, so "বাসা" (home) is never read as "বাস" (bus).
const BANGLA_ENDINGS = new Set(['র', 'ের', 'এর', 'ে', 'য়', 'তে', 'কে', 'টা', 'টি', 'গুলো', 'ও'].map((e) => e.normalize('NFC')))

/** The same word, allowing a plural or a Bangla ending. */
export function sameWord(token: string, word: string): boolean {
  if (token === word) return true
  if (!token.startsWith(word)) return false
  const ending = token.slice(word.length)
  return BANGLA.test(word) ? BANGLA_ENDINGS.has(ending) : word.length >= 3 && (ending === 's' || ending === 'es')
}

interface Entry { words: string[]; topic: Topic }

const ENTRIES: Entry[] = TOPICS
  .flatMap((topic) => topic.words.split(',').map((w) => ({ words: noteTokens(w), topic })))
  .sort((a, b) => b.words.length - a.words.length)

// By the first letters, still longest first, so a long CSV import stays quick
const BY_FIRST = new Map<string, Entry[]>()
for (const e of ENTRIES) {
  const key = e.words[0].slice(0, 2)
  const same = BY_FIRST.get(key)
  if (same) same.push(e)
  else BY_FIRST.set(key, [e])
}

export interface KeywordMatch {
  id: string
  at: number // position of the first matched word
  length: number // how many words matched
  strong: boolean
}

// The shortest name is the widest one: "Subscription" before "Youtube Subscription".
// Until migration 048 runs, some names still end in "(general)".
const plainLength = (c: NamedCategory) => c.name.replace(/ \(general\)$/, '').length

// `categories` comes most used first, which settles a tie between equal names
function categoryFor(topic: Topic, categories: NamedCategory[]): string | null {
  const usable = categories.filter((c) => c.type === topic.type)
  for (const kind of topic.goesIn) {
    const named = usable.filter((c) => kind.test(c.name)).sort((a, b) => plainLength(a) - plainLength(b))
    if (named.length > 0) return named[0].id
  }
  // A whole group fits only when there is nothing in it to choose between
  for (const kind of topic.goesIn) {
    const inGroup = usable.filter((c) => c.main_group && kind.test(c.main_group))
    if (inGroup.length === 1) return inGroup[0].id
  }
  return null
}

/** The user's category for the clearest known word in the text, or null. */
export function matchKeywords(text: string, type: 'Expense' | 'Income', categories: NamedCategory[]): KeywordMatch | null {
  const tokens = noteTokens(text)
  const found: { entry: Entry; at: number }[] = []
  for (let at = 0; at < tokens.length;) {
    const entry = BY_FIRST.get(tokens[at].slice(0, 2))?.find(
      (e) => e.topic.type === type && e.words.every((w, i) => at + i < tokens.length && sameWord(tokens[at + i], w)),
    )
    if (entry) found.push({ entry, at })
    at += entry?.words.length ?? 1
  }
  // What comes first is usually what was paid for: "gift shirt", "lunch at KFC"
  found.sort((a, b) => b.entry.topic.weight - a.entry.topic.weight || a.at - b.at)
  for (const { entry, at } of found) {
    const id = categoryFor(entry.topic, categories)
    if (id) return { id, at, length: entry.words.length, strong: entry.topic.weight === 3 || entry.words.length > 1 }
  }
  return null
}
