# Official-source check, 28 November 2026

Claude read the official pages below on **28 Nov 2026** and updated the data to match them.
**Nothing is marked verified**: that is your job (THE VERIFIED-DATA RULE). For each country, open the
links, compare with the quotes, and if they match set `"verified": true` and `"lastVerified": "YYYY-MM-DD"`
on the rules (and the country's `lastVerified`, and `arrivalCard.verified`).

`npm run check-data` still lists everything waiting for you.

---

## Thailand: big change, now complete
**Sources**
- MFA press briefing, 3 Sep 2026: https://www.mfa.go.th/en/content/pb-summary-03092026-en
  > "published in the Royal Gazette as of 31 August 2026 … (2) revoking the 60-day visa exemption scheme; (3) revising the
  > 30-day visa exemption scheme for tourism purposes by expanding the number of eligible countries/territories to 60;
  > (4) introducing the new 15-day visa exemption scheme … for two countries/territories; and, (5) revising the Visa on
  > Arrival (VOA) scheme to reduce the number of eligible countries/territories to three. These measures will therefore
  > take effect from 15 September 2026"
- 30-day list (60 names, dated 15 Sep 2026): https://image.mfa.go.th/mfa/0/7pRkP4tkCe/Visa_update_2569/%E0%B8%9C.30.pdf
- 15-day list (Seychelles, Mauritius): https://image.mfa.go.th/mfa/0/zE6021nSnu/%E0%B8%9A%E0%B8%A3%E0%B8%B4%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B8%9B%E0%B8%A3%E0%B8%B0%E0%B8%8A%E0%B8%B2%E0%B8%8A%E0%B8%99/%E0%B8%9C.15.pdf
- Visa on arrival (Azerbaijan, Belarus, Serbia): https://image.mfa.go.th/mfa/0/zE6021nSnu/%E0%B8%9A%E0%B8%A3%E0%B8%B4%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B8%9B%E0%B8%A3%E0%B8%B0%E0%B8%8A%E0%B8%B2%E0%B8%8A%E0%B8%99/VoA.pdf
- Bilateral agreements (24 Feb 2025): https://image.mfa.go.th/mfa/0/zE6021nSnu/0303/Bilat_Ordinary.pdf
- TDAC: https://tdac.immigration.go.th/ → "Foreigners are required to submit their arrival card information 3 days in advance of their arrival date in Thailand."

**Changed:** the 60-day group is gone. New groups: 30 days (60 countries), 15 days, visa on arrival (15 days),
bilateral 90 / 30 / 14 days. Everyone else: e-Visa (default). `needsCheck` emptied (the lists are complete).
Mexico, Andorra, Monaco and San Marino are no longer visa-free (not on the new lists).
**Still to decide:** does "3 days in advance" include the arrival day? (`includesArrivalDay` is null.)

## Singapore: complete
**Source:** ICA Visa Guidelines (page says "Last updated 28 Oct 2026"):
https://www.ica.gov.sg/information-and-e-services/entry-and-departure/entering-singapore/visa-guidelines
> "If your travel document is issued by one of the countries or places listed below, you will require a valid visa…"
> (34 names: Afghanistan … Yemen) "…A Palestinian Authority passport"
> "Your period of stay is determined by the electronic visit pass (e-Pass) issued to you at the checkpoint."
> "You must still submit your SG Arrival Card within 3 days before arriving in Singapore."

**Changed:** one "visa required" group (34 + Palestine); everyone else visa-free with the stay set on arrival
(the page gives no fixed number, so the site no longer says "30 days"). Transit rule (VFTF): the page says nationals of
the CIS, Georgia, Turkmenistan and Ukraine "may be eligible" too, so they were added to that rule's `needsCheck`
(not applied until you confirm the accepted visas).

## Taiwan: complete, several corrections
**Sources**
- Visa-Exempt Entry (updated 2026-07-17): https://www.boca.gov.tw/cp-149-4486-7785a-2.html
- Trial extension (2026-07-17): https://www.boca.gov.tw/cp-220-8253-ff790-2.html
  > "extend the trial visa-free entry program for one year for nationals of Thailand, Brunei, and the Philippines from
  > August 1, 2026, to July 31, 2027 … Nationals of Cambodia will no longer be eligible for these two initiatives from August 1, 2026."
- Travel Authorization Certificate: https://www.boca.gov.tw/cp-220-1885-b6ae7-2.html
  > "may stay in Taiwan for 30 days" … "Valid resident or permanent resident card or status / Valid entry visa /
  > Resident card or visa that has expired less than 10 years prior to the date of arrival"

**Corrections made**
- Haiti removed (not on the official list).
- Belize, Saint Kitts and Nevis, Saint Lucia, Saint Vincent: 30 days (was 90).
- Added: Albania, Chile, Kosovo, Honduras (90), North Macedonia (90, until 31 Mar 2030), Dominican Republic (30), Oman (14),
  Thailand / Brunei / Philippines (14, trial until 31 Jul 2027).
- Online permit (TAC): 30 days (was 14); residence cards and visas expired < 10 years count; now only India, Indonesia,
  Vietnam, Myanmar and Laos; apply link https://niaspeedy.immigration.gov.tw/nia_southeast
- **Arrival card moved:** new link https://twac.immigration.gov.tw/ and a window of 7 calendar days:
  > "Within seven days prior to arriving in Taiwan (ROC), please complete an online immigration arrival card"

## Malaysia: nearly complete
**Sources**
- Immigration Department: https://www.imi.gov.my/index.php/en/main-services/visa/visa-requirement-by-country/
  > "India** citizen: visa exempts until 31st December 2026." "Visa is not required for a stay of less than one (1) month
  > for ASEAN nationals except Myanmar."
- MYVISA list: https://malaysiavisa.imi.gov.my/assets/faq/nationalities-exempted.html
  > "eVISA is only compulsory for 31 specific nationalities" … "Myanmar passport holders … visa-free entry for up to 14 days, effective 1 October 2025."
- MYVISA FAQ: https://malaysiavisa.imi.gov.my/faq/
  > "Starting September 1st, 2026, Chinese citizens … can enter Malaysia visa-free … up to 30 days per entry."

**Changed:** eVISA group (30 nationalities incl. India after its exemption); Myanmar 14 days; China visa-free 30 days
with **no end date** (the old 31 Dec 2026 end date was wrong); India's exemption confirmed to end 31 Dec 2026; Brunei
added to the 30-day ASEAN group; all other nationalities visa-free with the stay set on arrival.
**Still open (`needsCheck`):** Israel, North Korea, British National (Overseas): not on the lists.
The existing 90-day and 30-day groups keep their old stay lengths, which the official page does not state.

## Indonesia: complete
**Sources** (Directorate General of Immigration):
- Visa on arrival list (97 entries) and calling-visa list: https://www.imigrasi.go.id/wna/daftar-negara-voa-bvk-calling-visa/daftar-%20negara-subjek-visa-on-arrival?golden_visa=0
- Visa-free visit (BVK) list: https://www.imigrasi.go.id/wna/daftar-negara-voa-bvk-calling-visa/daftar-negara-bebas-visa-kunjungan?golden_visa=0

**Changed:** visa-free list (19: ASEAN + Suriname, Colombia, Hong Kong, Türkiye, Brazil, Peru, Kazakhstan, Macao,
Belarus); visa on arrival for the rest of the 97; calling visa (special approval) for Afghanistan, Israel, North Korea,
Liberia, Nigeria, Somalia; everyone else: e-Visa online (default). **To confirm:** the visa-free list does not state the
length of stay (we keep 30 days). A second list on the same page also names Azerbaijan and Mauritius; they were left
on e-Visa until you check which list that is.

## Vietnam: complete
**Sources**
- MOFA visa exemption list: https://mofa.gov.vn/tin-chi-tiet/chi-tiet/viet-nam-39-s-visa-exemption-list-57163-596.html
- Resolution 229/NQ-CP (12 more European countries, 45 days for tourism, 15 Aug 2025 to 14 Aug 2028), reported by the
  national broadcaster VOV: https://vov.gov.vn/vietnam-grants-45-day-visa-waivers-to-citizens-from-12-countries-dtnew-1105461
  (not yet on the MOFA page; please confirm with an official source)

**Corrections made:** Belarus 30 days (was 45); Myanmar 30 days (was 14); added Kazakhstan and Mongolia (30) and the
12 Resolution 229 countries; 45-day groups now end 14 Mar 2028 / 14 Aug 2028. MOFA: "Foreigners holding British National
Oversea (BNO) passports are not exempted from visa requirement" (they use the e-Visa).

## Cambodia: partly done
**Source:** Royal Embassy of Cambodia in Berlin (MFAIC site), table "as of 25 September 2026":
https://recberlin.mfaic.gov.kh/en-us/visa-exemption

**Corrections made:** Thailand 14 days (was 30); added Maldives (30) and Seychelles (15).
**Not done:** who can use the eVisa or a visa on arrival. evisa.gov.kh blocks automated visits (anti-bot page), so the
128 other passports stay in `needsCheck`. Please check https://www.evisa.gov.kh/ in your browser.

---

## Could not be checked from here (the sites block cloud servers)
Please check these in your own browser:

- **Japan:** https://www.mofa.go.jp/j_info/visit/visa/short/novisa.html. Compare with our `visa-free-90` and
  `visa-free-15` groups. Question: is Brunei 15 days (our data) or 30? Is Qatar visa-exempt now? 12 passports in `needsCheck`.
- **Philippines:** https://dfa.gov.ph/ (list of countries for 30-day visa-free entry under E.O. 408). Our data
  places 66 passports in its lists; 116 are in `needsCheck`. Also check India (14 days visa-free since 2025?) and China (14 days, NAIA and
  Cebu only, from 16 Jan 2026, according to a DFA consulate page).
- **South Korea:** https://www.k-eta.go.kr/ and the "Visa-Free Entry" page of any Korean embassy (overseas.mofa.go.kr).
  103 passports in `needsCheck`, plus the draft transit rule (nobody applied yet). K-ETA temporary exemption for 22–23
  countries runs until 31 Dec 2026 according to embassy notices.

## Not changed
- Rules were never marked verified.
- The report email (you asked to leave it).
- Arrival cards whose official wording could not be found on the page: Malaysia (MDAC), Indonesia, Cambodia, Korea,
  Philippines, Japan.
