export interface Country { code: string; name: string; currency: string; timezone: string }

export const COUNTRIES: Country[] = [
  ["DZ", "Algeria", "DZD", "Africa/Algiers"], ["AO", "Angola", "AOA", "Africa/Luanda"], ["BJ", "Benin", "XOF", "Africa/Porto-Novo"],
  ["BW", "Botswana", "BWP", "Africa/Gaborone"], ["BF", "Burkina Faso", "XOF", "Africa/Ouagadougou"], ["BI", "Burundi", "BIF", "Africa/Bujumbura"],
  ["CV", "Cabo Verde", "CVE", "Atlantic/Cape_Verde"], ["CM", "Cameroon", "XAF", "Africa/Douala"], ["CF", "Central African Republic", "XAF", "Africa/Bangui"],
  ["TD", "Chad", "XAF", "Africa/Ndjamena"], ["KM", "Comoros", "KMF", "Indian/Comoro"], ["CG", "Congo", "XAF", "Africa/Brazzaville"],
  ["CD", "DR Congo", "CDF", "Africa/Kinshasa"], ["CI", "Côte d'Ivoire", "XOF", "Africa/Abidjan"], ["DJ", "Djibouti", "DJF", "Africa/Djibouti"],
  ["EG", "Egypt", "EGP", "Africa/Cairo"], ["GQ", "Equatorial Guinea", "XAF", "Africa/Malabo"], ["ER", "Eritrea", "ERN", "Africa/Asmara"],
  ["SZ", "Eswatini", "SZL", "Africa/Mbabane"], ["ET", "Ethiopia", "ETB", "Africa/Addis_Ababa"], ["GA", "Gabon", "XAF", "Africa/Libreville"],
  ["GM", "Gambia", "GMD", "Africa/Banjul"], ["GH", "Ghana", "GHS", "Africa/Accra"], ["GN", "Guinea", "GNF", "Africa/Conakry"],
  ["GW", "Guinea-Bissau", "XOF", "Africa/Bissau"], ["KE", "Kenya", "KES", "Africa/Nairobi"], ["LS", "Lesotho", "LSL", "Africa/Maseru"],
  ["LR", "Liberia", "LRD", "Africa/Monrovia"], ["LY", "Libya", "LYD", "Africa/Tripoli"], ["MG", "Madagascar", "MGA", "Indian/Antananarivo"],
  ["MW", "Malawi", "MWK", "Africa/Blantyre"], ["ML", "Mali", "XOF", "Africa/Bamako"], ["MR", "Mauritania", "MRU", "Africa/Nouakchott"],
  ["MU", "Mauritius", "MUR", "Indian/Mauritius"], ["MA", "Morocco", "MAD", "Africa/Casablanca"], ["MZ", "Mozambique", "MZN", "Africa/Maputo"],
  ["NA", "Namibia", "NAD", "Africa/Windhoek"], ["NE", "Niger", "XOF", "Africa/Niamey"], ["NG", "Nigeria", "NGN", "Africa/Lagos"],
  ["RW", "Rwanda", "RWF", "Africa/Kigali"], ["ST", "São Tomé and Príncipe", "STN", "Africa/Sao_Tome"], ["SN", "Senegal", "XOF", "Africa/Dakar"],
  ["SC", "Seychelles", "SCR", "Indian/Mahe"], ["SL", "Sierra Leone", "SLE", "Africa/Freetown"], ["SO", "Somalia", "SOS", "Africa/Mogadishu"],
  ["ZA", "South Africa", "ZAR", "Africa/Johannesburg"], ["SS", "South Sudan", "SSP", "Africa/Juba"], ["SD", "Sudan", "SDG", "Africa/Khartoum"],
  ["TZ", "Tanzania", "TZS", "Africa/Dar_es_Salaam"], ["TG", "Togo", "XOF", "Africa/Lome"], ["TN", "Tunisia", "TND", "Africa/Tunis"],
  ["UG", "Uganda", "UGX", "Africa/Kampala"], ["ZM", "Zambia", "ZMW", "Africa/Lusaka"], ["ZW", "Zimbabwe", "ZWG", "Africa/Harare"],
].map(([code, name, currency, timezone]) => ({ code, name, currency, timezone }) as Country);

export const CURRENCIES = [...new Set(["USD", "EUR", "GBP", ...COUNTRIES.map((c) => c.currency)])].sort();
export const countryName = (code: string) => COUNTRIES.find((c) => c.code === code)?.name ?? code;
