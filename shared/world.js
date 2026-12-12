/**
 * Geographic distribution, speaker reach, and practical use-cases for each
 * language in Parlance — powering the interactive 3D World Language Globe (#world).
 *
 * `countries` is how many countries speak the language, as it is written ("21", "67+"). Hindi
 * and Japanese have none: where they are spoken is a sentence of its own in each interface
 * language (world.reach.hi, world.reach.ja in src/i18n).
 */
export const WORLD_LANGUAGES = {
  es: {
    code: 'es',
    speakers: '560M+',
    countries: '21',
    accent: '#4de1ff',
    spotColor: [0.30, 0.88, 1.0],
    center: { lat: 14, lon: -66 },
    helpful: [
      'Travel across Spain, Mexico, Central & South America',
      'Everyday life & business across the Americas and US hubs',
      'Literature, cinema, football, and global remote work',
    ],
    hubs: [
      { name: 'Madrid', region: 'Spain · Europe', lat: 40.4, lon: -3.7, radius: 9, note: 'Iberian hub & European gateway' },
      { name: 'Mexico City', region: 'Mexico', lat: 19.4, lon: -99.1, radius: 13, note: 'Largest Spanish-speaking metropolis' },
      { name: 'Bogotá', region: 'Colombia · Andes', lat: 4.7, lon: -74.1, radius: 11, note: 'Clear neutral accent across northern South America' },
      { name: 'Buenos Aires', region: 'Argentina · Southern Cone', lat: -34.6, lon: -58.4, radius: 12, note: 'Rioplatense culture, design & tech hub' },
      { name: 'Lima', region: 'Peru · Pacific Andes', lat: -12.0, lon: -77.0, radius: 9, note: 'Andean heritage & culinary capital' },
      { name: 'Miami', region: 'United States · Caribbean', lat: 25.8, lon: -80.2, radius: 8, note: 'Bilingual bridge between North & Latin America' },
    ],
  },
  fr: {
    code: 'fr',
    speakers: '320M+',
    countries: '29',
    accent: '#7ab8ff',
    spotColor: [0.46, 0.74, 1.0],
    center: { lat: 28, lon: 4 },
    helpful: [
      'Western Europe (France, Belgium, Switzerland, Luxembourg)',
      'International diplomacy (UN, EU, Olympics, NGOs)',
      'Fast-growing West & North African business & travel hubs + Québec',
    ],
    hubs: [
      { name: 'Paris', region: 'France · Europe', lat: 48.9, lon: 2.35, radius: 9, note: 'Global capital of culture, fashion & gastronomy' },
      { name: 'Geneva', region: 'Switzerland', lat: 46.2, lon: 6.15, radius: 6, note: 'International diplomacy & the UN’s European seat' },
      { name: 'Montréal', region: 'Québec · Canada', lat: 45.5, lon: -73.6, radius: 10, note: 'North America’s vibrant French-speaking metropolis' },
      { name: 'Dakar', region: 'Senegal · West Africa', lat: 14.7, lon: -17.4, radius: 12, note: 'West African arts, commerce & coastal gateway' },
      { name: 'Casablanca', region: 'Morocco · Maghreb', lat: 33.6, lon: -7.6, radius: 9, note: 'Major Francophone business & Atlantic port hub' },
      { name: 'Kinshasa', region: 'DR Congo · Central Africa', lat: -4.3, lon: 15.3, radius: 13, note: 'The world’s largest French-speaking city' },
    ],
  },
  de: {
    code: 'de',
    speakers: '135M+',
    countries: '6',
    accent: '#78e6d0',
    spotColor: [0.44, 0.90, 0.80],
    center: { lat: 49, lon: 10.5 },
    helpful: [
      'Engineering, automotive, science & EU’s largest economy',
      'Tuition-free universities across Germany & Austria',
      'Central European travel: Berlin, Munich, Vienna, Zurich',
    ],
    hubs: [
      { name: 'Berlin', region: 'Germany', lat: 52.5, lon: 13.4, radius: 8, note: 'Startup, art & tech capital of Central Europe' },
      { name: 'Munich', region: 'Bavaria · Germany', lat: 48.1, lon: 11.6, radius: 7, note: 'Engineering, research & Alpine gateway' },
      { name: 'Vienna', region: 'Austria', lat: 48.2, lon: 16.4, radius: 7, note: 'Classical music, architecture & Central Europe hub' },
      { name: 'Zurich', region: 'Switzerland', lat: 47.4, lon: 8.5, radius: 6, note: 'Global finance, precision science & ETH' },
      { name: 'Hamburg', region: 'Northern Germany', lat: 53.5, lon: 10.0, radius: 6, note: 'Maritime trade & media powerhouse' },
    ],
  },
  it: {
    code: 'it',
    speakers: '85M+',
    countries: '4',
    accent: '#ffd28a',
    spotColor: [1.0, 0.80, 0.50],
    center: { lat: 42.5, lon: 12.5 },
    helpful: [
      'Travel across Italy, Sicily, Sardinia & southern Switzerland',
      'Architecture, design, fashion, culinary arts & opera',
      'Historic Mediterranean trade & European heritage',
    ],
    hubs: [
      { name: 'Rome', region: 'Lazio · Italy', lat: 41.9, lon: 12.5, radius: 8, note: 'Eternal City of history, cinema & diplomacy' },
      { name: 'Milan', region: 'Lombardy · Italy', lat: 45.5, lon: 9.2, radius: 7, note: 'World capital of industrial design & fashion' },
      { name: 'Florence', region: 'Tuscany · Italy', lat: 43.8, lon: 11.2, radius: 6, note: 'Birthplace of Renaissance art & standard Italian' },
      { name: 'Naples', region: 'Southern Italy', lat: 40.8, lon: 14.3, radius: 7, note: 'Mediterranean culinary & coastal culture' },
      { name: 'Lugano', region: 'Ticino · Switzerland', lat: 46.0, lon: 8.95, radius: 5, note: 'Largest city of Italian-speaking Switzerland' },
    ],
  },
  pt: {
    code: 'pt',
    speakers: '265M+',
    countries: '9',
    accent: '#6ae8b8',
    spotColor: [0.38, 0.90, 0.72],
    center: { lat: -8, lon: -34 },
    helpful: [
      'Brazil — South America’s largest economy & cultural giant',
      'Portugal — Europe’s Atlantic remote-work & travel favorite',
      'Lusophone Africa (Angola, Mozambique, Cabo Verde) & Macau',
    ],
    hubs: [
      { name: 'São Paulo', region: 'Brazil', lat: -23.5, lon: -46.6, radius: 14, note: 'Financial & creative engine of South America' },
      { name: 'Rio de Janeiro', region: 'Brazil', lat: -22.9, lon: -43.2, radius: 10, note: 'Iconic coastal music, cinema & travel hub' },
      { name: 'Lisbon', region: 'Portugal · Europe', lat: 38.7, lon: -9.1, radius: 8, note: 'Atlantic European tech & coastal capital' },
      { name: 'Luanda', region: 'Angola · Southern Africa', lat: -8.8, lon: 13.2, radius: 11, note: 'Fast-growing Lusophone Atlantic metropolis' },
      { name: 'Maputo', region: 'Mozambique · Indian Ocean', lat: -25.9, lon: 32.6, radius: 10, note: 'East African Lusophone coastal gateway' },
    ],
  },
  hi: {
    code: 'hi',
    speakers: '600M+',
    accent: '#ffb96e',
    spotColor: [1.0, 0.70, 0.38],
    center: { lat: 23, lon: 79 },
    helpful: [
      'Everyday conversation & travel across North & Central India',
      'World’s most populous nation, booming tech & startup market',
      'Cinema, music, Nepal, Fiji & thriving global communities',
    ],
    hubs: [
      { name: 'New Delhi', region: 'NCR · India', lat: 28.6, lon: 77.2, radius: 12, note: 'Heart of Hindi media, government & culture' },
      { name: 'Mumbai', region: 'Maharashtra · India', lat: 19.1, lon: 72.9, radius: 10, note: 'Financial capital & Hindi cinema (Bollywood)' },
      { name: 'Jaipur', region: 'Rajasthan · India', lat: 26.9, lon: 75.8, radius: 9, note: 'Heritage, architecture & Northern travel circuit' },
      { name: 'Varanasi', region: 'Uttar Pradesh · India', lat: 25.3, lon: 83.0, radius: 10, note: 'Ancient literary & cultural cradle along the Ganges' },
      { name: 'Kathmandu', region: 'Nepal · Himalayas', lat: 27.7, lon: 85.3, radius: 7, note: 'Widely understood across Himalayan trade & travel' },
      { name: 'Suva', region: 'Fiji · South Pacific', lat: -18.1, lon: 178.4, radius: 8, note: 'Official Fiji Hindi heritage in the Pacific' },
    ],
  },
  ja: {
    code: 'ja',
    speakers: '125M+',
    accent: '#ff96b8',
    spotColor: [1.0, 0.58, 0.72],
    center: { lat: 36, lon: 138 },
    helpful: [
      'Deep travel across Tokyo, Kyoto, Osaka, Hokkaido & Okinawa',
      'Robotics, gaming, design, anime, craft & hospitality',
      'World’s fourth-largest economy & precision engineering',
    ],
    hubs: [
      { name: 'Tokyo', region: 'Kantō · Japan', lat: 35.7, lon: 139.7, radius: 8, note: 'World’s largest metropolis & innovation hub' },
      { name: 'Kyoto', region: 'Kansai · Japan', lat: 35.0, lon: 135.8, radius: 6, note: 'Traditional temples, tea ceremony & craft' },
      { name: 'Osaka', region: 'Kansai · Japan', lat: 34.7, lon: 135.5, radius: 6, note: 'Street food, commerce & warm Kansai dialect' },
      { name: 'Sapporo', region: 'Hokkaido · Japan', lat: 43.1, lon: 141.3, radius: 7, note: 'Northern alpine nature & winter culture' },
      { name: 'Fukuoka', region: 'Kyushu · Japan', lat: 33.6, lon: 130.4, radius: 6, note: 'Startup-friendly gateway to East Asia' },
    ],
  },
  en: {
    code: 'en',
    speakers: '1.5B+',
    countries: '67+',
    accent: '#68dcff',
    spotColor: [0.40, 0.86, 1.0],
    center: { lat: 28, lon: -42 },
    helpful: [
      'Global lingua franca for science, aviation, tech & business',
      'Effortless travel across 6 continents & international airports',
      'Top universities, internet knowledge & global remote careers',
    ],
    hubs: [
      { name: 'London', region: 'United Kingdom', lat: 51.5, lon: -0.1, radius: 9, note: 'Global finance, theatre & European gateway' },
      { name: 'New York', region: 'United States', lat: 40.7, lon: -74.0, radius: 13, note: 'International media, UN & commerce capital' },
      { name: 'San Francisco', region: 'US West Coast', lat: 37.8, lon: -122.4, radius: 11, note: 'Global technology & AI epicenter' },
      { name: 'Toronto', region: 'Canada', lat: 43.7, lon: -79.4, radius: 10, note: 'Multicultural North American hub' },
      { name: 'Singapore', region: 'Southeast Asia', lat: 1.35, lon: 103.8, radius: 9, note: 'Asia-Pacific business & aviation crossroads' },
      { name: 'Sydney', region: 'Australia · Oceania', lat: -33.9, lon: 151.2, radius: 12, note: 'Pacific business, design & coastal hub' },
    ],
  },
};
