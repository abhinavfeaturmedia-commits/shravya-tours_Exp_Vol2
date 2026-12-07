import { Package } from '../../types';
import { lookupInterCityRoute } from '../../utils/transitDistanceEngine';
import { IndiaRegionKey, projectGeoToSvg } from './indiaMapAtlas';

export type CircuitCategory = 'spiritual' | 'himalayas' | 'coastal' | 'royal' | 'weekend';

export type MonthSeasonQuality = 'peak' | 'pleasant' | 'offpeak';

export interface CircuitRouteStop {
  name: string;
  shortName: string;
  lon: number;
  lat: number;
  x: number;
  y: number;
  lookupKey?: string;
  stayNote?: string;
}

export interface CircuitSampleDay {
  day: number;
  title: string;
  summary: string;
}

export interface CircuitDestination {
  id: string;
  name: string;
  shortLabel: string;
  labelSide: 'left' | 'right' | 'top' | 'bottom';
  labelOffset: { dx: number; dy: number };
  region: Exclude<IndiaRegionKey, 'all'>;
  stateIds: string[];
  tagline: string;
  category: CircuitCategory;
  categoryLabel: string;
  departureHubs: Array<'Mumbai' | 'Pune' | 'Delhi'>;
  x: number;
  y: number;
  duration: string;
  daysCount: number;
  price: number;
  packageId?: string;
  packageKeywords: string[];
  image: string;
  circuitCities: string[];
  routeStops: CircuitRouteStop[];
  highlights: string[];
  bestSeason: string;
  bestMonths: MonthSeasonQuality[]; // 12 items: Jan -> Dec
  sampleDays: CircuitSampleDay[];
}

export interface RouteLegEstimate {
  from: string;
  to: string;
  distanceKm: number;
  durationLabel: string;
  mode: 'road' | 'ferry' | 'flight';
}

export const CATEGORY_FALLBACK_IMAGES: Record<CircuitCategory, string> = {
  spiritual: 'https://images.unsplash.com/photo-1705952484283-19c31e37e0e4?auto=format&fit=crop&w=900&q=80',
  himalayas: 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?auto=format&fit=crop&w=900&q=80',
  coastal: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=900&q=80',
  royal: 'https://images.unsplash.com/photo-1599661046289-e31897846e41?auto=format&fit=crop&w=900&q=80',
  weekend: 'https://images.unsplash.com/photo-1600251869898-96138e5e3ad4?auto=format&fit=crop&w=900&q=80',
};

export const MONTH_LABELS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'] as const;

const makeStop = (
  name: string,
  shortName: string,
  lon: number,
  lat: number,
  lookupKey?: string,
  stayNote?: string
): CircuitRouteStop => ({
  name,
  shortName,
  lon,
  lat,
  ...projectGeoToSvg(lon, lat),
  lookupKey,
  stayNote,
});

const makePin = (lon: number, lat: number) => projectGeoToSvg(lon, lat);

export const INDIA_CIRCUITS: CircuitDestination[] = [
  {
    id: 'varanasi-ayodhya',
    name: 'Divine Spiritual Circuit',
    shortLabel: 'Varanasi',
    labelSide: 'right',
    labelOffset: { dx: 14, dy: 4 },
    region: 'north',
    stateIds: ['uttar-pradesh'],
    tagline: 'Varanasi • Prayagraj • Chitrakoot • Ayodhya',
    category: 'spiritual',
    categoryLabel: 'Spiritual Trail',
    departureHubs: ['Mumbai', 'Pune', 'Delhi'],
    ...makePin(82.9739, 25.3176),
    duration: '4 Days / 3 Nights',
    daysCount: 4,
    price: 46999,
    packageId: '5d4b8f01-7bfd-4483-9c02-ec825200bd0e',
    packageKeywords: ['varanasi', 'ayodhya', 'prayagraj', 'kashi'],
    image: 'https://images.unsplash.com/photo-1571536802807-30451e3955d8?auto=format&fit=crop&w=900&q=80',
    circuitCities: ['Varanasi Ghats', 'Prayagraj Sangam', 'Chitrakoot', 'Ayodhya Ram Mandir'],
    routeStops: [
      makeStop('Varanasi Ghats & Kashi Vishwanath', 'Varanasi', 82.9739, 25.3176, 'varanasi', '2N Stay'),
      makeStop('Prayagraj Triveni Sangam', 'Prayagraj', 81.8463, 25.4358, 'prayagraj', 'En route'),
      makeStop('Chitrakoot Sacred Shrines', 'Chitrakoot', 80.9036, 25.1973, 'chitrakoot', 'En route'),
      makeStop('Ayodhya Ram Janmabhoomi', 'Ayodhya', 82.1998, 26.7922, 'ayodhya', '1N Stay'),
    ],
    highlights: [
      'Priority Darshan assistance at Shri Ram Janmabhoomi Mandir, Ayodhya',
      'Evening Ganga Aarti from private reserved boat on Dashashwamedh Ghat',
      'Holy Sangam boat ride at Prayagraj and Ram Ghat evening walk',
      'Chauffeured private AC luxury vehicle with verified tour chaperone',
    ],
    bestSeason: 'Oct to March',
    bestMonths: ['peak', 'peak', 'peak', 'pleasant', 'offpeak', 'offpeak', 'offpeak', 'offpeak', 'pleasant', 'peak', 'peak', 'peak'],
    sampleDays: [
      { day: 1, title: 'Arrive Varanasi & Evening Ganga Aarti', summary: 'Airport pickup, Kashi Vishwanath corridor visit & reserved boat view of Dashashwamedh Aarti.' },
      { day: 2, title: 'Sunrise Boat Ride & Prayagraj Sangam', summary: 'Morning Subah-e-Banaras boat ride followed by highway transfer to Triveni Sangam.' },
      { day: 3, title: 'Chitrakoot Shrines to Ayodhya', summary: 'Visit sacred ghats en route and arrive at Ayodhya for Saryu Aarti.' },
      { day: 4, title: 'Shri Ram Mandir Darshan & Departure', summary: 'Morning darshan at Ram Janmabhoomi & Hanuman Garhi before return transfer.' },
    ],
  },
  {
    id: 'kashmir',
    name: 'Kashmir & Valley of Bliss',
    shortLabel: 'Kashmir',
    labelSide: 'left',
    labelOffset: { dx: -14, dy: -6 },
    region: 'north',
    stateIds: ['jammu-and-kashmir'],
    tagline: 'Srinagar • Gulmarg • Pahalgam • Sonmarg',
    category: 'himalayas',
    categoryLabel: 'Himalayan Escape',
    departureHubs: ['Delhi', 'Mumbai'],
    ...makePin(74.7973, 34.0837),
    duration: '5 Days / 4 Nights',
    daysCount: 5,
    price: 28500,
    packageKeywords: ['kashmir', 'srinagar', 'gulmarg', 'pahalgam'],
    image: 'https://images.unsplash.com/photo-1595815771614-ade9d652a65d?auto=format&fit=crop&w=900&q=80',
    circuitCities: ['Srinagar Dal Lake', 'Sonmarg', 'Gulmarg Gondola', 'Pahalgam Valley'],
    routeStops: [
      makeStop('Srinagar & Dal Lake Houseboat', 'Srinagar', 74.7973, 34.0837, 'srinagar', '2N Stay'),
      makeStop('Sonmarg Meadow of Gold', 'Sonmarg', 75.2917, 34.3037, 'sonmarg', 'Day Trip'),
      makeStop('Gulmarg Gondola Ridge', 'Gulmarg', 74.3805, 34.0484, 'gulmarg', '1N Stay'),
      makeStop('Pahalgam Betaab Valley', 'Pahalgam', 75.315, 34.0161, 'pahalgam', '1N Stay'),
    ],
    highlights: [
      'Private Shikara ride at golden hour on Dal Lake',
      'Phase 1 & 2 Gondola cable car ride in Gulmarg',
      'Scenic Betaab Valley & Aru Valley excursion in Pahalgam',
      'Heritage pinewood houseboat stay with central heating',
    ],
    bestSeason: 'Year-Round (Snow Dec–Feb, Blooms Apr–Aug)',
    bestMonths: ['peak', 'peak', 'pleasant', 'peak', 'peak', 'peak', 'pleasant', 'pleasant', 'pleasant', 'peak', 'pleasant', 'peak'],
    sampleDays: [
      { day: 1, title: 'Srinagar Arrival & Shikara Cruise', summary: 'Transfer to Dal Lake heritage houseboat and sunset Shikara cruise past floating gardens.' },
      { day: 2, title: 'Sonmarg Glacier Excursion', summary: 'Scenic drive along Sindh River to Thajiwas Glacier with optional pony ride.' },
      { day: 3, title: 'Gulmarg Gondola & Snow Meadows', summary: 'Ride Asia’s highest cable car to Apharwat Peak and enjoy meadow walks.' },
      { day: 4, title: 'Saffron Fields to Pahalgam', summary: 'Stop at Pampore saffron fields and Avantipura ruins en route to Lidder River.' },
      { day: 5, title: 'Betaab Valley & Srinagar Airport Drop', summary: 'Morning exploration of Aru & Betaab valleys followed by departure.' },
    ],
  },
  {
    id: 'ladakh',
    name: 'Leh Ladakh High-Altitude Expedition',
    shortLabel: 'Ladakh',
    labelSide: 'right',
    labelOffset: { dx: 14, dy: -6 },
    region: 'north',
    stateIds: ['ladakh'],
    tagline: 'Leh • Khardung La • Nubra Valley • Pangong Tso',
    category: 'himalayas',
    categoryLabel: 'Himalayan Escape',
    departureHubs: ['Delhi', 'Mumbai'],
    ...makePin(77.5771, 34.1526),
    duration: '6 Days / 5 Nights',
    daysCount: 6,
    price: 32999,
    packageKeywords: ['ladakh', 'leh', 'pangong', 'nubra'],
    image: 'https://images.unsplash.com/photo-1619837374214-f5b9eb80876d?auto=format&fit=crop&w=900&q=80',
    circuitCities: ['Leh Town', 'Sham Valley', 'Nubra Hunder Dunes', 'Pangong Lake'],
    routeStops: [
      makeStop('Leh Acclimatization & Shanti Stupa', 'Leh', 77.5771, 34.1526, 'leh', '2N Stay'),
      makeStop('Nubra Valley via Khardung La', 'Nubra', 77.562, 34.686, 'nubra', '1N Stay'),
      makeStop('Pangong Tso via Shyok River', 'Pangong', 78.6606, 33.7595, 'pangong', '1N Camp'),
      makeStop('Leh Return via Chang La', 'Leh Return', 77.5771, 34.1526, 'leh', '1N Stay'),
    ],
    highlights: [
      'Cross iconic Khardung La pass into Nubra Valley sand dunes',
      'Sunrise lakeside stay beside color-changing Pangong Tso',
      'Double-humped Bactrian camel safari in Hunder',
      'Oxygen-equipped SUV with Inner Line Permits pre-arranged',
    ],
    bestSeason: 'May to September',
    bestMonths: ['offpeak', 'offpeak', 'offpeak', 'pleasant', 'peak', 'peak', 'peak', 'peak', 'peak', 'pleasant', 'offpeak', 'offpeak'],
    sampleDays: [
      { day: 1, title: 'Fly into Leh & Rest Day', summary: 'Gentle acclimatization, evening stroll through Leh Market and Shanti Stupa.' },
      { day: 2, title: 'Sham Valley & Indus-Zanskar Sangam', summary: 'Visit Hall of Fame, Magnetic Hill, Gurudwara Pathar Sahib, and river confluence.' },
      { day: 3, title: 'Khardung La to Nubra Dunes', summary: 'Drive across high mountain pass to Diskit Monastery and Hunder white dunes.' },
      { day: 4, title: 'Shyok Route to Pangong Lake', summary: 'Dramatic mountain gorge drive straight to Pangong shoreline cottages.' },
      { day: 5, title: 'Chang La Pass & Thiksey Monastery', summary: 'Morning reflection walk at Pangong and return via Thiksey & Rancho School.' },
      { day: 6, title: 'Leh Airport Departure', summary: 'Early morning transfer to Kushok Bakula Rimpochee Airport.' },
    ],
  },
  {
    id: 'himachal',
    name: 'Himachal Highland Trail',
    shortLabel: 'Himachal',
    labelSide: 'left',
    labelOffset: { dx: -14, dy: 2 },
    region: 'north',
    stateIds: ['himachal-pradesh'],
    tagline: 'Shimla • Manali • Solang Valley • Atal Tunnel',
    category: 'himalayas',
    categoryLabel: 'Himalayan Escape',
    departureHubs: ['Delhi'],
    ...makePin(77.1892, 32.2432),
    duration: '6 Days / 5 Nights',
    daysCount: 6,
    price: 24999,
    packageKeywords: ['himachal', 'shimla', 'manali', 'solang'],
    image: 'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?auto=format&fit=crop&w=900&q=80',
    circuitCities: ['Shimla Mall Road', 'Kufri', 'Manali', 'Solang & Sissu'],
    routeStops: [
      makeStop('Shimla Colonial Ridge', 'Shimla', 77.1734, 31.1048, 'shimla', '2N Stay'),
      makeStop('Kufri Himalayan Park', 'Kufri', 77.267, 31.0979, 'kufri', 'Excursion'),
      makeStop('Manali & Hadimba Cedar Forest', 'Manali', 77.1892, 32.2432, 'manali', '3N Stay'),
      makeStop('Solang Valley & Sissu via Atal Tunnel', 'Sissu', 77.1292, 32.4789, 'sissu', 'Day Trip'),
    ],
    highlights: [
      'Drive through the 9 km Atal Tunnel into snowy Lahaul Valley (Sissu)',
      'Paragliding and snow ATV experiences at Solang Valley',
      'Heritage walk across Shimla Ridge, Christ Church & Mall Road',
      'Kullu valley river rafting stop & cedar temple visits',
    ],
    bestSeason: 'Sep to June',
    bestMonths: ['peak', 'peak', 'peak', 'peak', 'peak', 'peak', 'offpeak', 'offpeak', 'pleasant', 'peak', 'peak', 'peak'],
    sampleDays: [
      { day: 1, title: 'Delhi / Chandigarh to Shimla', summary: 'Drive up the Shivalik hills to check into your pine-view Shimla resort.' },
      { day: 2, title: 'Kufri Ridge & Mall Road', summary: 'Morning excursion to Kufri viewpoints and evening heritage promenade walk.' },
      { day: 3, title: 'Beas Valley Drive to Manali', summary: 'Scenic mountain highway along Pandoh Dam and Kullu riverbanks.' },
      { day: 4, title: 'Solang Valley & Atal Tunnel Sissu', summary: 'Cross Atal Tunnel to Sissu Waterfall and adventure activities at Solang.' },
      { day: 5, title: 'Old Manali Cafes & Hadimba Temple', summary: 'Cedar forest shrine, Vashisht hot springs, and riverside cafe evening.' },
      { day: 6, title: 'Return Drive to Chandigarh / Delhi', summary: 'Morning breakfast and smooth drop transfer.' },
    ],
  },
  {
    id: 'uttarakhand-chardham',
    name: 'Uttarakhand & Sacred Himalayan Trail',
    shortLabel: 'Uttarakhand',
    labelSide: 'right',
    labelOffset: { dx: 14, dy: 2 },
    region: 'north',
    stateIds: ['uttarakhand'],
    tagline: 'Haridwar • Rishikesh • Rudraprayag • Kedarnath / Badrinath',
    category: 'spiritual',
    categoryLabel: 'Spiritual Trail',
    departureHubs: ['Delhi', 'Mumbai'],
    ...makePin(78.2676, 30.0869),
    duration: '6 Days / 5 Nights',
    daysCount: 6,
    price: 28999,
    packageKeywords: ['uttarakhand', 'rishikesh', 'haridwar', 'kedarnath', 'chardham', 'nainital'],
    image: 'https://images.unsplash.com/photo-1712510817140-917938f92e5b?auto=format&fit=crop&w=900&q=80',
    circuitCities: ['Haridwar Har Ki Pauri', 'Rishikesh', 'Rudraprayag', 'Kedarnath'],
    routeStops: [
      makeStop('Haridwar Ganga Aarti', 'Haridwar', 78.1642, 29.9457, 'haridwar', '1N Stay'),
      makeStop('Rishikesh Laxman Jhula', 'Rishikesh', 78.2676, 30.0869, 'rishikesh', '1N Stay'),
      makeStop('Rudraprayag Confluence', 'Rudraprayag', 78.9811, 30.2844, 'rudraprayag', '2N Stay'),
      makeStop('Kedarnath Dham Shrine', 'Kedarnath', 79.0669, 30.7346, 'kedarnath', '1N Stay'),
    ],
    highlights: [
      'Sacred evening Ganga Aarti at Har Ki Pauri & Parmarth Niketan',
      'Alaknanda–Mandakini river confluence viewpoints at Devprayag & Rudraprayag',
      'Kedarnath / Badrinath darshan registration and helicopter pad assistance',
      'Mountain-experienced driver with comfortable AC Innova / Tempo Traveller',
    ],
    bestSeason: 'May–Jun & Sep–Nov',
    bestMonths: ['offpeak', 'offpeak', 'pleasant', 'pleasant', 'peak', 'peak', 'offpeak', 'offpeak', 'peak', 'peak', 'pleasant', 'offpeak'],
    sampleDays: [
      { day: 1, title: 'Delhi to Haridwar Evening Aarti', summary: 'Highway arrival in Haridwar for sunset aarti on the Ganga banks.' },
      { day: 2, title: 'Rishikesh & Devprayag Sangam', summary: 'Cross Laxman Jhula and drive along Bhagirathi–Alaknanda river gorge.' },
      { day: 3, title: 'Guptkashi / Sonprayag Base', summary: 'Ascend Garhwal mountain valleys and complete yatra biometric verification.' },
      { day: 4, title: 'Shri Kedarnath Dham Darshan', summary: 'Trek or helicopter ascent to Kedarnath shrine for evening aarti.' },
      { day: 5, title: 'Descent to Rishikesh Retreat', summary: 'Return to peaceful riverside resort in Rishikesh for dinner.' },
      { day: 6, title: 'Return Transfer to Delhi', summary: 'Breakfast by the Ganga and comfortable drop at airport/station.' },
    ],
  },
  {
    id: 'golden-triangle',
    name: 'Golden Triangle Imperial Express',
    shortLabel: 'Taj & Agra',
    labelSide: 'right',
    labelOffset: { dx: 14, dy: 4 },
    region: 'north',
    stateIds: ['delhi', 'uttar-pradesh', 'rajasthan'],
    tagline: 'New Delhi • Agra Taj Mahal • Fatehpur Sikri • Jaipur',
    category: 'royal',
    categoryLabel: 'Royal Heritage',
    departureHubs: ['Delhi', 'Mumbai'],
    ...makePin(78.0081, 27.1767),
    duration: '5 Days / 4 Nights',
    daysCount: 5,
    price: 21500,
    packageKeywords: ['golden triangle', 'agra', 'taj mahal', 'delhi'],
    image: 'https://images.unsplash.com/photo-1564507592333-c60657eea523?auto=format&fit=crop&w=900&q=80',
    circuitCities: ['Delhi Heritage', 'Agra Taj Mahal', 'Jaipur Pink City'],
    routeStops: [
      makeStop('New & Old Delhi Monuments', 'Delhi', 77.209, 28.6139, 'delhi', '1N Stay'),
      makeStop('Agra Taj Mahal Sunrise', 'Agra', 78.0081, 27.1767, 'agra', '1N Stay'),
      makeStop('Jaipur Amber & Hawa Mahal', 'Jaipur', 75.7873, 26.9124, 'jaipur', '2N Stay'),
    ],
    highlights: [
      'Skip-the-line sunrise entry at the Taj Mahal & Agra Fort',
      'Yamuna Expressway + Delhi–Mumbai Expressway rapid luxury transit',
      'Guided UNESCO walk through Qutub Minar, Humayun Tomb & Fatehpur Sikri',
      'Jaipur Pink City Bazaar, Hawa Mahal & Amer Fort courtyard tour',
    ],
    bestSeason: 'Oct to March',
    bestMonths: ['peak', 'peak', 'peak', 'pleasant', 'offpeak', 'offpeak', 'offpeak', 'pleasant', 'pleasant', 'peak', 'peak', 'peak'],
    sampleDays: [
      { day: 1, title: 'Delhi Heritage Discovery', summary: 'Explore India Gate, Qutub Minar, Lotus Temple & Old Delhi rickshaw trail.' },
      { day: 2, title: 'Yamuna Expy to Agra Fort', summary: 'Afternoon visit to Agra Fort and Mehtab Bagh sunset view across the Taj.' },
      { day: 3, title: 'Taj Mahal Sunrise & Fatehpur Sikri', summary: 'Golden sunrise inside Taj Mahal, then sandstone city drive to Jaipur.' },
      { day: 4, title: 'Royal Jaipur Forts & Palaces', summary: 'Amer Fort jeep climb, City Palace museum, and Jantar Mantar.' },
      { day: 5, title: 'Return via Delhi–Jaipur Highway', summary: 'Morning artisanal bazaar stop before Delhi airport/rail drop.' },
    ],
  },
  {
    id: 'rajasthan',
    name: 'Royal Rajputana Heritage',
    shortLabel: 'Rajasthan',
    labelSide: 'left',
    labelOffset: { dx: -14, dy: 2 },
    region: 'west',
    stateIds: ['rajasthan'],
    tagline: 'Jaipur • Pushkar • Jodhpur • Udaipur',
    category: 'royal',
    categoryLabel: 'Royal Heritage',
    departureHubs: ['Delhi', 'Mumbai'],
    ...makePin(73.7125, 24.5854),
    duration: '6 Days / 5 Nights',
    daysCount: 6,
    price: 54129,
    packageId: '06d9ab59-580a-4fca-b7e8-922f2c254e37',
    packageKeywords: ['rajasthan', 'udaipur', 'jaipur', 'jodhpur'],
    image: 'https://images.unsplash.com/photo-1599661046289-e31897846e41?auto=format&fit=crop&w=900&q=80',
    circuitCities: ['Jaipur Pink City', 'Pushkar', 'Jodhpur Blue City', 'Udaipur Lake Pichola'],
    routeStops: [
      makeStop('Jaipur Pink City & Amer Fort', 'Jaipur', 75.7873, 26.9124, 'jaipur', '2N Stay'),
      makeStop('Pushkar Sacred Lake', 'Pushkar', 74.5511, 26.4897, 'pushkar', 'En route'),
      makeStop('Jodhpur Mehrangarh Fort', 'Jodhpur', 73.0243, 26.2389, 'jodhpur', '1N Stay'),
      makeStop('Udaipur Lake Pichola', 'Udaipur', 73.7125, 24.5854, 'udaipur', '2N Stay'),
    ],
    highlights: [
      'Sunset boat cruise along Lake Pichola overlooking Jag Mandir',
      'Private guided walkthrough of Amer Fort and Mehrangarh Ramparts',
      'Authentic candlelit Rajasthani thali dining experience',
      'Boutique heritage Haveli hotel accommodation',
    ],
    bestSeason: 'Oct to March',
    bestMonths: ['peak', 'peak', 'peak', 'pleasant', 'offpeak', 'offpeak', 'offpeak', 'pleasant', 'pleasant', 'peak', 'peak', 'peak'],
    sampleDays: [
      { day: 1, title: 'Jaipur Arrival & Chokhi Dhani', summary: 'Welcome in Pink City followed by evening Rajasthani cultural folk dinner.' },
      { day: 2, title: 'Amer Fort, Hawa Mahal & City Palace', summary: 'Full day admiring royal Rajput architecture and rooftop palaces.' },
      { day: 3, title: 'Pushkar Oasis to Jodhpur Blue City', summary: 'Visit sacred Brahma Temple & ghats en route to Sun City.' },
      { day: 4, title: 'Mehrangarh Fort & Ranakpur to Udaipur', summary: 'Marvel at marble carvings at Ranakpur Jain temples into the Aravalli hills.' },
      { day: 5, title: 'Udaipur City Palace & Lake Pichola', summary: 'Royal courtyard walk and sunset cruise around Lake Palace.' },
      { day: 6, title: 'Saheliyon-ki-Bari & Departure', summary: 'Relaxed lakeside breakfast and airport transfer.' },
    ],
  },
  {
    id: 'sikkim',
    name: 'Himalayan Bliss – Sikkim & Darjeeling',
    shortLabel: 'Sikkim',
    labelSide: 'top',
    labelOffset: { dx: 0, dy: -16 },
    region: 'east',
    stateIds: ['sikkim', 'west-bengal'],
    tagline: 'Gangtok • Tsomgo Lake • Darjeeling Toy Train',
    category: 'himalayas',
    categoryLabel: 'Himalayan Escape',
    departureHubs: ['Delhi', 'Mumbai'],
    ...makePin(88.6138, 27.3314),
    duration: '5 Days / 4 Nights',
    daysCount: 5,
    price: 97031,
    packageId: '9d33e237-1d0d-4c15-a614-07199a15745d',
    packageKeywords: ['sikkim', 'gangtok', 'darjeeling', 'tsomgo'],
    image: 'https://images.unsplash.com/photo-1544735716-392fe2489ffa?auto=format&fit=crop&w=900&q=80',
    circuitCities: ['Gangtok MG Marg', 'Tsomgo Glacial Lake', 'Darjeeling Toy Train'],
    routeStops: [
      makeStop('Gangtok Monastery Ridge', 'Gangtok', 88.6138, 27.3314, 'gangtok', '2N Stay'),
      makeStop('Tsomgo Lake & Nathula', 'Tsomgo', 88.7634, 27.3752, 'tsomgo', 'Excursion'),
      makeStop('Darjeeling Tiger Hill & Toy Train', 'Darjeeling', 88.2627, 27.041, 'darjeeling', '2N Stay'),
    ],
    highlights: [
      'Sunrise view of Mount Kanchenjunga from Tiger Hill',
      'Excursion to high-altitude glacial Tsomgo Lake and Baba Mandir',
      'UNESCO World Heritage Darjeeling Himalayan Toy Train ride',
      'Fresh Orthodox tea tasting in lush Makaibari tea estate',
    ],
    bestSeason: 'Mar–Jun & Oct–Dec',
    bestMonths: ['pleasant', 'pleasant', 'peak', 'peak', 'peak', 'pleasant', 'offpeak', 'offpeak', 'pleasant', 'peak', 'peak', 'peak'],
    sampleDays: [
      { day: 1, title: 'Bagdogra to Gangtok Mountain Drive', summary: 'Follow the emerald Teesta River valley up to Gangtok MG Marg.' },
      { day: 2, title: 'Tsomgo Frozen Lake & Baba Mandir', summary: 'Yak ride beside glacial alpine lake at 12,310 ft elevation.' },
      { day: 3, title: 'Rumtek Monastery & Drive to Darjeeling', summary: 'Cross tea-carpeted hills into colonial Darjeeling.' },
      { day: 4, title: 'Tiger Hill Sunrise & Joy Train', summary: 'Golden Kanchenjunga peaks at dawn and heritage steam train loop.' },
      { day: 5, title: 'Tea Estate Stop & Airport Return', summary: 'Pick up first-flush Darjeeling tea before Bagdogra drop.' },
    ],
  },
  {
    id: 'meghalaya',
    name: 'Meghalaya Living Bridges & Clouds',
    shortLabel: 'Meghalaya',
    labelSide: 'right',
    labelOffset: { dx: 14, dy: 4 },
    region: 'east',
    stateIds: ['meghalaya', 'assam'],
    tagline: 'Guwahati • Shillong • Cherrapunji • Dawki River',
    category: 'himalayas',
    categoryLabel: 'Himalayan Escape',
    departureHubs: ['Delhi', 'Mumbai'],
    ...makePin(91.8933, 25.5788),
    duration: '5 Days / 4 Nights',
    daysCount: 5,
    price: 26999,
    packageKeywords: ['meghalaya', 'shillong', 'cherrapunji', 'dawki', 'kaziranga'],
    image: 'https://images.unsplash.com/photo-1610701288758-dc024b74897b?auto=format&fit=crop&w=900&q=80',
    circuitCities: ['Guwahati', 'Shillong Umiam Lake', 'Cherrapunji Falls', 'Dawki Crystal River'],
    routeStops: [
      makeStop('Guwahati Kamakhya Gateway', 'Guwahati', 91.7362, 26.1445, 'guwahati', 'Gateway'),
      makeStop('Shillong Scotland of the East', 'Shillong', 91.8933, 25.5788, 'shillong', '2N Stay'),
      makeStop('Cherrapunji Living Root Bridges', 'Sohra', 91.7322, 25.2702, 'cherrapunji', '1N Stay'),
      makeStop('Dawki Umngot Crystal Boating', 'Dawki', 92.0226, 25.1846, 'dawki', '1N Stay'),
    ],
    highlights: [
      'Crystal-clear boat ride floating over pebbles on Umngot River, Dawki',
      'Trek to the centuries-old Double-Decker Living Root Bridge',
      'Nohkalikai Waterfall, Mawsmai Limestone Caves & Krang Suri Falls',
      'Umiam Lake sunset viewpoint and Shillong local cafe walk',
    ],
    bestSeason: 'Oct to May',
    bestMonths: ['peak', 'peak', 'peak', 'peak', 'pleasant', 'offpeak', 'offpeak', 'offpeak', 'pleasant', 'peak', 'peak', 'peak'],
    sampleDays: [
      { day: 1, title: 'Guwahati to Shillong via Umiam Lake', summary: 'Scenic Khasi Hills drive with sunset stop at Barapani Umiam Lake.' },
      { day: 2, title: 'Cherrapunji Caves & Waterfalls', summary: 'Explore Nohkalikai Falls, Seven Sisters Falls & Mawsmai Caves.' },
      { day: 3, title: 'Nongriat Double-Decker Root Bridge', summary: 'Guided nature trail through lush subtropical canopy.' },
      { day: 4, title: 'Mawlynnong Cleanest Village & Dawki', summary: 'Glass-clear river boating and Krang Suri turquoise falls.' },
      { day: 5, title: 'Elephant Falls & Guwahati Airport', summary: 'Morning Kamakhya Darshan option before evening flight.' },
    ],
  },
  {
    id: 'maharashtra-jyotirlinga',
    name: 'Maharashtra Sacred Jyotirlinga & Shirdi',
    shortLabel: 'Shirdi',
    labelSide: 'right',
    labelOffset: { dx: 14, dy: -6 },
    region: 'west',
    stateIds: ['maharashtra'],
    tagline: 'Bhimashankar • Shirdi • Grishneshwar • Trimbakeshwar',
    category: 'spiritual',
    categoryLabel: 'Spiritual Trail',
    departureHubs: ['Mumbai', 'Pune'],
    ...makePin(74.4777, 19.7645),
    duration: '5 Days / 4 Nights',
    daysCount: 5,
    price: 38500,
    packageId: '7e3e7fe1-4629-41a3-b8a7-3cf7c2f035fa',
    packageKeywords: ['jyotirlinga', 'shirdi', 'bhimashankar', 'trimbakeshwar', 'maharashtra'],
    image: 'https://images.unsplash.com/photo-1582510003544-4d00b7f74220?auto=format&fit=crop&w=900&q=80',
    circuitCities: ['Pune / Bhimashankar', 'Shirdi Sai Temple', 'Grishneshwar Ellora', 'Trimbakeshwar Nashik'],
    routeStops: [
      makeStop('Bhimashankar Sahyadri Shrine', 'Bhimashankar', 73.5358, 19.0721, 'bhimashankar', '1N Stay'),
      makeStop('Shirdi Sai Sansthan', 'Shirdi', 74.4777, 19.7645, 'shirdi', '1N Stay'),
      makeStop('Grishneshwar & Ellora Caves', 'Ellora', 75.1695, 20.025, 'ellora', '1N Stay'),
      makeStop('Trimbakeshwar Nashik', 'Trimbakeshwar', 73.5305, 19.9322, 'trimbakeshwar', '1N Stay'),
    ],
    highlights: [
      'Darshan at 3 holy Jyotirlinga shrines of Maharashtra',
      'VIP Kakad Aarti booking assistance at Shirdi Sai Sansthan',
      'Smooth door-to-door luxury cab pickup from Mumbai or Pune',
      'Samruddhi Mahamarg expressway connectivity & Ellora heritage stop',
    ],
    bestSeason: 'July to Feb',
    bestMonths: ['peak', 'peak', 'pleasant', 'offpeak', 'offpeak', 'pleasant', 'peak', 'peak', 'peak', 'peak', 'peak', 'peak'],
    sampleDays: [
      { day: 1, title: 'Pune / Mumbai to Bhimashankar', summary: 'Morning pickup, Sahyadri forest temple darshan and evening check-in.' },
      { day: 2, title: 'Shani Shingnapur & Shirdi Sai Darshan', summary: 'Proceed to Shirdi for peaceful evening Samadhi Mandir darshan.' },
      { day: 3, title: 'Grishneshwar Jyotirlinga & Ellora', summary: 'Visit UNESCO Kailasa Temple caves and 12th Jyotirlinga shrine.' },
      { day: 4, title: 'Nashik Panchavati & Trimbakeshwar', summary: 'Godavari banks heritage walk and Trimbakeshwar temple visit.' },
      { day: 5, title: 'Kasara Ghat Return to Mumbai / Pune', summary: 'Breakfast and comfortable drop at home or station.' },
    ],
  },
  {
    id: 'mahabaleshwar',
    name: 'Mahabaleshwar & Panchgani Retreat',
    shortLabel: 'Mahabaleshwar',
    labelSide: 'left',
    labelOffset: { dx: -16, dy: 14 },
    region: 'west',
    stateIds: ['maharashtra'],
    tagline: 'Strawberry Farms • Arthur Seat • Venna Lake • Pratapgad',
    category: 'weekend',
    categoryLabel: 'Weekend Getaway',
    departureHubs: ['Mumbai', 'Pune'],
    ...makePin(73.6577, 17.9237),
    duration: '3 Days / 2 Nights',
    daysCount: 3,
    price: 23998,
    packageId: '0e45521f-dc26-454c-a52f-62ca9ff83f46',
    packageKeywords: ['mahabaleshwar', 'panchgani', 'mapro'],
    image: 'https://images.unsplash.com/photo-1600251869898-96138e5e3ad4?auto=format&fit=crop&w=900&q=80',
    circuitCities: ['Panchgani Tableland', 'Mahabaleshwar Venna Lake', 'Pratapgad Fort'],
    routeStops: [
      makeStop('Panchgani Sydney Point & Tableland', 'Panchgani', 73.7998, 17.924, 'panchgani', 'En route'),
      makeStop('Mahabaleshwar Valley Resort', 'Mahabaleshwar', 73.6577, 17.9237, 'mahabaleshwar', '2N Stay'),
      makeStop('Pratapgad Hill Fortress', 'Pratapgad', 73.5806, 17.9373, 'pratapgad', 'Excursion'),
    ],
    highlights: [
      'Chauffeured road trip from Mumbai or Pune in premium sedan/SUV',
      'Fresh organic strawberry farm & Mapro Garden tasting stop',
      'Sunset boating on misty Venna Lake & Arthur Seat viewpoint',
      'Luxury valley-view resort stay with private balcony',
    ],
    bestSeason: 'Year-Round (Misty Monsoon & Cool Winters)',
    bestMonths: ['peak', 'peak', 'pleasant', 'pleasant', 'pleasant', 'peak', 'peak', 'peak', 'peak', 'peak', 'peak', 'peak'],
    sampleDays: [
      { day: 1, title: 'Wai Ghats Drive & Panchgani Tableland', summary: 'Check in via Parsi Point and enjoy sunset boating at Venna Lake.' },
      { day: 2, title: 'Arthur Seat, Old Mahabaleshwar & Pratapgad', summary: 'Explore Sahyadri ridge viewpoints, Mapro Garden & historic Maratha fort.' },
      { day: 3, title: 'Strawberry Picking & Return Drive', summary: 'Leisurely mountain breakfast and smooth drop back to Pune or Mumbai.' },
    ],
  },
  {
    id: 'goa',
    name: 'Goa Coastal Serenity & Catamaran',
    shortLabel: 'Goa',
    labelSide: 'left',
    labelOffset: { dx: -14, dy: 4 },
    region: 'west',
    stateIds: ['goa'],
    tagline: 'North Goa Sunset • Fontainhas Latin Quarter • Palolem Bay',
    category: 'coastal',
    categoryLabel: 'Beach & Coastal',
    departureHubs: ['Mumbai', 'Pune'],
    ...makePin(73.8278, 15.4909),
    duration: '4 Days / 3 Nights',
    daysCount: 4,
    price: 18500,
    packageKeywords: ['goa', 'panaji', 'calangute', 'palolem'],
    image: 'https://images.unsplash.com/photo-1512343879784-a960bf40e7f2?auto=format&fit=crop&w=900&q=80',
    circuitCities: ['Calangute & Chapora', 'Panaji Latin Quarter', 'Old Goa Basilica', 'Palolem Bay'],
    routeStops: [
      makeStop('North Goa Fort Aguada & Beaches', 'North Goa', 73.7734, 15.492, 'calangute', '2N Stay'),
      makeStop('Panaji Fontainhas & Old Goa', 'Panaji', 73.8278, 15.4909, 'panaji', 'Heritage'),
      makeStop('South Goa Palolem Lagoon', 'South Goa', 74.0232, 15.01, 'palolem', '1N Stay'),
    ],
    highlights: [
      'Private sunset catamaran sailing along the Mandovi–Arabian Sea mouth',
      'Guided Portuguese heritage walk in colorful Fontainhas, Panaji',
      'Beachfront resort with pool & coastal seafood tasting',
      'Sanitized private AC cab from Mopa/Dabolim Airport or Madgaon',
    ],
    bestSeason: 'Oct to May',
    bestMonths: ['peak', 'peak', 'peak', 'pleasant', 'pleasant', 'offpeak', 'offpeak', 'offpeak', 'pleasant', 'peak', 'peak', 'peak'],
    sampleDays: [
      { day: 1, title: 'Arrive Goa & Sunset Beach Lounge', summary: 'Airport transfer to beach resort and evening sunset at Chapora / Vagator.' },
      { day: 2, title: 'North Goa Forts & Catamaran Sail', summary: 'Fort Aguada sea views and golden-hour Mandovi catamaran cruise.' },
      { day: 3, title: 'Fontainhas Walk & South Goa Cove', summary: 'Explore vibrant Latin Quarter lanes and peaceful Palolem sands.' },
      { day: 4, title: 'Coastal Brunch & Airport Drop', summary: 'Pick up Goan cashew treats before departure.' },
    ],
  },
  {
    id: 'kerala',
    name: 'Kerala Backwaters & Tea Gardens',
    shortLabel: 'Kerala',
    labelSide: 'left',
    labelOffset: { dx: -14, dy: 4 },
    region: 'south',
    stateIds: ['kerala'],
    tagline: 'Fort Kochi • Munnar Tea Hills • Thekkady • Alleppey Houseboat',
    category: 'coastal',
    categoryLabel: 'Beach & Backwaters',
    departureHubs: ['Mumbai', 'Delhi'],
    ...makePin(76.3388, 9.4981),
    duration: '6 Days / 5 Nights',
    daysCount: 6,
    price: 26450,
    packageId: '9ad55b7a-1664-4c30-9940-838e7e433afb',
    packageKeywords: ['kerala', 'munnar', 'alleppey', 'thekkady', 'kochi'],
    image: 'https://images.unsplash.com/photo-1602216056096-3b40cc0c9944?auto=format&fit=crop&w=900&q=80',
    circuitCities: ['Kochi Fort', 'Munnar Tea Hills', 'Thekkady Spice Garden', 'Alleppey Backwaters'],
    routeStops: [
      makeStop('Fort Kochi Chinese Nets', 'Kochi', 76.2673, 9.9312, 'cochin', '1N Stay'),
      makeStop('Munnar Misty Tea Estates', 'Munnar', 77.0595, 10.0889, 'munnar', '2N Stay'),
      makeStop('Thekkady Periyar Wildlife', 'Thekkady', 77.1615, 9.6031, 'thekkady', '1N Stay'),
      makeStop('Alleppey Private Houseboat', 'Alleppey', 76.3388, 9.4981, 'alleppey', '1N Cruise'),
    ],
    highlights: [
      'Exclusive overnight private Kettuvallam houseboat with personal chef',
      'Cheeyappara waterfalls & Eravikulam tea hills drive in Munnar',
      'Periyar wildlife boat safari & evening Kathakali cultural show',
      'Authentic Ayurvedic rejuvenating spa session option',
    ],
    bestSeason: 'Sep to April',
    bestMonths: ['peak', 'peak', 'peak', 'pleasant', 'pleasant', 'offpeak', 'offpeak', 'pleasant', 'peak', 'peak', 'peak', 'peak'],
    sampleDays: [
      { day: 1, title: 'Fort Kochi Heritage & Sunset Harbor', summary: 'Chinese fishing nets, Jew Town spice market & Marine Drive walk.' },
      { day: 2, title: 'Munnar Waterfalls & Tea Valleys', summary: 'Ascend through cardamom hills past Cheeyappara Falls to Munnar.' },
      { day: 3, title: 'Eravikulam Park & Tea Museum', summary: 'Meet Nilgiri Tahr wildlife and tour emerald tea plantations.' },
      { day: 4, title: 'Thekkady Spice Trail & Lake Safari', summary: 'Aromatic spice plantation tour and Periyar Tiger Reserve cruise.' },
      { day: 5, title: 'Alleppey Private Houseboat Check-in', summary: 'Glide through coconut-lined Vembanad canals with Kerala Sadhya meals.' },
      { day: 6, title: 'Kochi Return & Airport Drop', summary: 'Morning canal sunrise breakfast and smooth transfer.' },
    ],
  },
  {
    id: 'andaman',
    name: 'Andaman Emerald Islands & Coral Reefs',
    shortLabel: 'Andaman',
    labelSide: 'left',
    labelOffset: { dx: -14, dy: 4 },
    region: 'east',
    stateIds: ['andaman-nicobar'],
    tagline: 'Port Blair • Havelock Radhanagar • Neil Island',
    category: 'coastal',
    categoryLabel: 'Beach & Coastal',
    departureHubs: ['Mumbai', 'Delhi'],
    ...makePin(92.7265, 11.6234),
    duration: '6 Days / 5 Nights',
    daysCount: 6,
    price: 34999,
    packageKeywords: ['andaman', 'port blair', 'havelock', 'neil'],
    image: 'https://images.unsplash.com/photo-1586359716568-3e1907e4cf9f?auto=format&fit=crop&w=900&q=80',
    circuitCities: ['Port Blair', 'Havelock Island', 'Neil Coral Bridge'],
    routeStops: [
      makeStop('Port Blair Cellular Jail', 'Port Blair', 92.7265, 11.6234, 'portblair', '2N Stay'),
      makeStop('Havelock Radhanagar & Elephant Beach', 'Havelock', 92.9896, 11.9761, 'havelock', '2N Stay'),
      makeStop('Neil Island Natural Bridge', 'Neil Island', 93.0439, 11.8312, 'neil', '1N Stay'),
    ],
    highlights: [
      'Private high-speed Makruzz / Nautika catamaran ferry transfers',
      'Asia’s finest white-sand sunset at Radhanagar Beach (No. 7)',
      'Guided coral reef snorkeling / scuba trial at Elephant Beach',
      'Cellular Jail Sound & Light Show in Port Blair',
    ],
    bestSeason: 'Oct to May',
    bestMonths: ['peak', 'peak', 'peak', 'peak', 'pleasant', 'offpeak', 'offpeak', 'offpeak', 'pleasant', 'peak', 'peak', 'peak'],
    sampleDays: [
      { day: 1, title: 'Port Blair Arrival & Cellular Jail Show', summary: 'Corbyn’s Cove beach drive followed by heritage Sound & Light tribute.' },
      { day: 2, title: 'Catamaran Ferry to Havelock Island', summary: 'Board morning cruise and witness glowing sunset at Radhanagar Beach.' },
      { day: 3, title: 'Elephant Beach Coral Reefs', summary: 'Speedboat ride for glass-bottom coral viewing and water sports.' },
      { day: 4, title: 'Neil Island Natural Coral Bridge', summary: 'Explore Laxmanpur & Bharatpur tranquil turquoise lagoons.' },
      { day: 5, title: 'Return Ferry to Port Blair', summary: 'Chidiya Tapu sunset point and coastal souvenir shopping.' },
      { day: 6, title: 'Veer Savarkar Airport Departure', summary: 'Morning drop after island breakfast.' },
    ],
  },
];

/**
 * Matches a curated circuit against Shrawello's live active packages from DataContext
 * so live prices, durations, cover photos, and /packages/:id links stay synchronized.
 */
export function matchLivePackageForCircuit(
  circuit: CircuitDestination,
  livePackages: Package[] = []
): Package | null {
  const active = livePackages.filter((p) => p.status !== 'Inactive');
  if (active.length === 0) return null;

  if (circuit.packageId) {
    const exact = active.find((p) => p.id === circuit.packageId);
    if (exact) return exact;
  }

  // Score keyword matches across title + location + overview
  let bestPkg: Package | null = null;
  let bestScore = 0;

  for (const pkg of active) {
    const haystack = `${pkg.title || ''} ${pkg.location || ''} ${pkg.theme || ''}`.toLowerCase();
    let score = 0;
    for (const kw of circuit.packageKeywords) {
      if (haystack.includes(kw.toLowerCase())) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestPkg = pkg;
    }
  }

  return bestScore > 0 ? bestPkg : null;
}

/**
 * Computes inter-stop distance and transit duration using Shrawello's TransitDistanceEngine,
 * falling back cleanly to geodesic highway/ferry estimates when a leg is outside the matrix.
 */
export function getCircuitLegEstimates(circuit: CircuitDestination): RouteLegEstimate[] {
  const stops = circuit.routeStops;
  const legs: RouteLegEstimate[] = [];

  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    const isFerry = circuit.id === 'andaman';

    if (!isFerry && a.lookupKey && b.lookupKey) {
      const exact = lookupInterCityRoute(a.lookupKey, b.lookupKey);
      if (exact) {
        const hrs = exact.drivingTimeHrs;
        const hrsText = hrs < 1 ? `${Math.round(hrs * 60)}m` : `${Number(hrs.toFixed(1))}h`;
        legs.push({
          from: a.shortName,
          to: b.shortName,
          distanceKm: exact.distanceKm,
          durationLabel: `${exact.distanceKm} km (~${hrsText})`,
          mode: 'road',
        });
        continue;
      }
    }

    // Haversine fallback * 1.28 road factor (or 1.15 sea factor for Andaman ferry)
    const toRad = (d: number) => (d * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(b.lat - a.lat);
    const dLon = toRad(b.lon - a.lon);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
    const airKm = 2 * R * Math.asin(Math.sqrt(h));
    const distKm = Math.max(12, Math.round(airKm * (isFerry ? 1.15 : 1.28)));
    const avgSpeed = isFerry ? 32 : circuit.category === 'himalayas' ? 34 : 52;
    const hrs = Math.max(0.5, distKm / avgSpeed);
    const hrsText = hrs < 1 ? `${Math.round(hrs * 60)}m` : `${Number(hrs.toFixed(1))}h`;

    legs.push({
      from: a.shortName,
      to: b.shortName,
      distanceKm: distKm,
      durationLabel: `${distKm} km (~${hrsText} ${isFerry ? 'ferry' : ''})`.trim(),
      mode: isFerry ? 'ferry' : 'road',
    });
  }

  return legs;
}
