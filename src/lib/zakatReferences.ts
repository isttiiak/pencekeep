// Sources for the Zakat calculator. Each was read before it was added, and the
// notes are our own words, not quotations. Hadith texts and gradings were
// checked against the open hadith-api dataset, which uses sunnah.com's numbers.

export interface ZakatReference {
  title: string
  note: string
  url: string
  group: 'Quran' | 'Hadith' | 'Guidance'
}

export const ZAKAT_REFERENCES = {
  q243: { group: 'Quran', title: 'Al-Baqarah 2:43', note: 'Commands prayer and paying Zakat.', url: 'https://quran.com/2/43' },
  q9103: { group: 'Quran', title: 'At-Tawbah 9:103', note: 'Charity taken from wealth purifies those who give it.', url: 'https://quran.com/9/103' },
  q960: { group: 'Quran', title: 'At-Tawbah 9:60', note: 'Names the eight groups who can receive Zakat.', url: 'https://quran.com/9/60' },
  q934: { group: 'Quran', title: 'At-Tawbah 9:34', note: 'Warns those who store up gold and silver and do not spend it in the way of Allah.', url: 'https://quran.com/9/34' },
  q2267: { group: 'Quran', title: 'Al-Baqarah 2:267', note: 'Give from the good things you have earned, and from what the earth produces.', url: 'https://quran.com/2/267' },
  q2280: { group: 'Quran', title: 'Al-Baqarah 2:280', note: 'Give someone in hardship time to repay. Letting the debt go is better still.', url: 'https://quran.com/2/280' },

  bukhari1395: { group: 'Hadith', title: 'Sahih al-Bukhari 1395', note: 'Zakat is taken from the wealthy and given to the poor.', url: 'https://sunnah.com/bukhari:1395' },
  bukhari1447: { group: 'Hadith', title: 'Sahih al-Bukhari 1447', note: 'No Zakat on less than five awaq of silver, which is 200 dirhams.', url: 'https://sunnah.com/bukhari:1447' },
  bukhari1454: { group: 'Hadith', title: 'Sahih al-Bukhari 1454', note: 'One fortieth (2.5%) is due on silver, and nothing below 200 dirhams.', url: 'https://sunnah.com/bukhari:1454' },
  abudawud1573: { group: 'Hadith', title: 'Sunan Abi Dawud 1573', note: '5 dirhams on 200 dirhams of silver and half a dinar on 20 dinars of gold, once a year has passed. Graded sahih by al-Albani. Zubair Ali Zai graded it weak.', url: 'https://sunnah.com/abudawud:1573' },
  ibnmajah1792: { group: 'Hadith', title: 'Sunan Ibn Majah 1792', note: 'No Zakat on wealth until a year has passed. Graded sahih by al-Albani. Zubair Ali Zai graded it weak.', url: 'https://sunnah.com/ibnmajah:1792' },
  abudawud1563: { group: 'Hadith', title: 'Sunan Abi Dawud 1563', note: 'A warning about gold bangles on which no Zakat was paid. Graded hasan by al-Albani.', url: 'https://sunnah.com/abudawud:1563' },
  abudawud1562: { group: 'Hadith', title: 'Sunan Abi Dawud 1562', note: 'Zakat on goods meant for trade. Graded weak by al-Albani.', url: 'https://sunnah.com/abudawud:1562' },

  nzfNisab: { group: 'Guidance', title: 'National Zakat Foundation (UK): nisab', note: 'Gives both pairs of weights. Use silver, unless gold is all you own.', url: 'https://nzf.org.uk/nisab/' },
  nzfDebts: { group: 'Guidance', title: 'National Zakat Foundation (UK): debts', note: 'Take off what is due now and up to a year of loan repayments, never interest.', url: 'https://nzf.org.uk/knowledge/payment-of-zakat-deductible-liabilities/' },
  nzfSolar: { group: 'Guidance', title: 'National Zakat Foundation (UK): solar year', note: 'Advises the lunar year at 2.5%. Says AAOIFI allows a solar year at 2.577%.', url: 'https://nzf.org.uk/knowledge/can-a-solar-year-be-used-for-zakat-calculation/' },
  nzfProperty: { group: 'Guidance', title: 'National Zakat Foundation (UK): property', note: 'Property bought to resell counts in full. For rented property only the rent you still have counts.', url: 'https://nzf.org.uk/knowledge/zakat-on-property/' },
  nzfFunds: { group: 'Guidance', title: 'National Zakat Foundation (UK): funds', note: 'A fund held for dividends counts at 25% of its value, a growth fund in full.', url: 'https://nzf.org.uk/knowledge/zakat-on-mutual-funds/' },
  czmCalculator: { group: 'Guidance', title: 'Center for Zakat Management (Bangladesh): calculator', note: 'Silver or gold, lunar or calendar year. Counts deposits, savings certificates and bonds, and loans you are sure to get back.', url: 'https://czm-bd.org/zakat-calculator/' },
  czmPersonal: { group: 'Guidance', title: 'Center for Zakat Management (Bangladesh): personal Zakat', note: 'Uses 595 g of silver and 85 g of gold. Things for personal use are exempt, but not gold and silver.', url: 'https://czm-bd.org/czm-personal-zakat' },
  sgLent: { group: 'Guidance', title: 'SeekersGuidance: money owed to you', note: 'How the schools treat loans likely and unlikely to be repaid. In the Hanafi school a likely one counts every year, and can be paid on once you receive it.', url: 'https://seekersguidance.org/answers/hanafi-fiqh/which-debts-affect-zakat-for-both-debtor-and-creditor/' },
  sgDebts: { group: 'Guidance', title: 'SeekersGuidance: long-term debts (Hanafi)', note: 'Take off up to a year of repayments, not the whole debt.', url: 'https://seekersguidance.org/answers/hanafi-fiqh/calculating-zakat-with-long-term-debts/' },
  sgInvest: { group: 'Guidance', title: 'SeekersGuidance: long-term investments (Hanafi)', note: 'Your share of a company’s cash, stock and money owed to it counts. Its buildings and machines do not.', url: 'https://seekersguidance.org/answers/hanafi-fiqh/how-is-zakat-calculated-on-long-term-investments/' },
  askimamJewellery: { group: 'Guidance', title: 'Askimam: gold jewellery in the four schools', note: 'The Hanafi school counts all gold jewellery. The other three generally leave out permitted jewellery that is worn.', url: 'https://islamqa.org/hanafi/askimam/985/i-heard-that-only-hanafi-fiqh-zakath-on-gold-jewellery-for-the-purpose-of-wearing-of-women-is-to-be-given-and-the-other-three-fiqh-no-need-for-zakath-on-gold-jewellery/' },
} as const satisfies Record<string, ZakatReference>

export type ZakatReferenceId = keyof typeof ZAKAT_REFERENCES
