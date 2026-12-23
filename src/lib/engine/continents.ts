/**
 * Every continent: which continents the Fun tab says he has been
 * to. A finished Fun thing that names a place (a country, or a city, region or
 * sight a trip would mention) counts for that place's continent; a finished
 * sub-thing counts its parent's places too ("Night market" under "Taipei
 * trip"). Worked out each time from the Fun tab, never stored, so a trip added,
 * edited or ticked in any way counts the same. A continent goal can still be
 * ticked by hand when a trip's name says nothing ("Cycling trip").
 */

export const CONTINENTS = [
  { key: "asia", title: "Asia" },
  { key: "europe", title: "Europe" },
  { key: "africa", title: "Africa" },
  { key: "north_america", title: "North America" },
  { key: "south_america", title: "South America" },
  { key: "oceania", title: "Australia and Oceania" },
  { key: "antarctica", title: "Antarctica" },
] as const;

export type ContinentKey = (typeof CONTINENTS)[number]["key"];

const PLACES: Record<ContinentKey, string> = {
  asia: `asia,india,goa,kerala,mumbai,delhi,rajasthan,jaipur,ladakh,rishikesh,varanasi,agra,taj mahal,darjeeling,dubai,abu dhabi,uae,united arab emirates,emirates,oman,muscat,qatar,doha,saudi,saudi arabia,riyadh,jeddah,mecca,bahrain,kuwait,israel,jerusalem,tel aviv,iran,tehran,iraq,baghdad,lebanon,beirut,syria,yemen,petra,wadi rum,amman,cappadocia,antalya,ankara,nepal,kathmandu,pokhara,everest,annapurna,bhutan,thimphu,paro,bangladesh,dhaka,sri lanka,colombo,ella,maldives,myanmar,burma,yangon,bagan,thailand,bangkok,phuket,krabi,pattaya,chiang mai,koh samui,koh phangan,phi phi,laos,luang prabang,vietnam,hanoi,ho chi minh,saigon,ha long,halong,da nang,hoi an,cambodia,angkor,angkor wat,siem reap,phnom penh,malaysia,kuala lumpur,langkawi,penang,borneo,sabah,singapore,indonesia,bali,jakarta,lombok,komodo,yogyakarta,philippines,manila,palawan,el nido,boracay,cebu,siargao,japan,tokyo,kyoto,osaka,hokkaido,okinawa,nara,hiroshima,mount fuji,fuji,korea,south korea,seoul,busan,jeju,taiwan,taipei,hong kong,macau,macao,beijing,shanghai,great wall,tibet,lhasa,mongolia,ulaanbaatar,kazakhstan,almaty,uzbekistan,samarkand,tashkent,kyrgyzstan,tajikistan,azerbaijan,baku,armenia,yerevan,tbilisi,pakistan,lahore,karachi,afghanistan`,
  europe:
    "europe,uk,united kingdom,great britain,britain,england,london,manchester,liverpool,oxford,edinburgh,scotland,highlands,wales,ireland,dublin,france,paris,lyon,marseille,provence,french riviera,cote d azur,monaco,monte carlo,germany,berlin,munich,hamburg,frankfurt,cologne,oktoberfest,austria,vienna,salzburg,hallstatt,innsbruck,switzerland,zurich,geneva,interlaken,zermatt,lucerne,swiss alps,alps,italy,rome,milan,venice,naples,amalfi,positano,sicily,sardinia,tuscany,lake como,dolomites,pisa,vatican,spain,madrid,barcelona,seville,granada,ibiza,mallorca,majorca,tenerife,canary islands,portugal,lisbon,porto,madeira,azores,algarve,netherlands,holland,amsterdam,rotterdam,belgium,brussels,bruges,luxembourg,denmark,copenhagen,norway,oslo,bergen,lofoten,tromso,svalbard,sweden,stockholm,finland,helsinki,lapland,rovaniemi,iceland,reykjavik,greece,athens,santorini,mykonos,crete,croatia,dubrovnik,zagreb,hvar,slovenia,ljubljana,bled,hungary,budapest,czech,czechia,czech republic,prague,poland,krakow,warsaw,slovakia,bratislava,romania,bucharest,transylvania,bulgaria,serbia,belgrade,montenegro,kotor,albania,tirana,bosnia,sarajevo,mostar,macedonia,malta,valletta,cyprus,estonia,tallinn,latvia,riga,lithuania,vilnius,ukraine,kyiv,kiev,russia,moscow,st petersburg,saint petersburg,istanbul,liechtenstein,andorra,gibraltar,san marino,scandinavia,balkans",
  africa:
    "africa,egypt,cairo,giza,pyramids of giza,luxor,aswan,sharm el sheikh,hurghada,morocco,marrakech,marrakesh,casablanca,fes,chefchaouen,sahara,tunisia,algeria,libya,kenya,nairobi,masai mara,maasai mara,mombasa,tanzania,zanzibar,serengeti,kilimanjaro,ngorongoro,uganda,rwanda,kigali,ethiopia,addis ababa,south africa,cape town,johannesburg,kruger,durban,namibia,sossusvlei,botswana,okavango,zimbabwe,victoria falls,zambia,mozambique,madagascar,mauritius,seychelles,ghana,accra,nigeria,lagos,senegal,dakar,ivory coast,cameroon,angola,sudan,somalia,djibouti,eritrea,malawi,lesotho,eswatini,swaziland,cape verde,reunion,gambia,sierra leone,liberia,benin,burkina faso,gabon",
  north_america:
    "north america,usa,united states,new york,nyc,manhattan,brooklyn,los angeles,hollywood,san francisco,las vegas,vegas,miami,orlando,disney world,chicago,boston,seattle,washington dc,hawaii,honolulu,maui,alaska,grand canyon,yellowstone,yosemite,california,texas,florida,utah,arizona,nevada,colorado,new orleans,nashville,silicon valley,route 66,canada,toronto,vancouver,montreal,banff,niagara,niagara falls,quebec,calgary,ottawa,mexico,cancun,mexico city,tulum,cabo,oaxaca,guatemala,belize,honduras,el salvador,nicaragua,costa rica,cuba,havana,jamaica,bahamas,dominican republic,puerto rico,barbados,trinidad,caribbean,greenland,bermuda,aruba,st lucia,saint lucia,haiti,antigua",
  south_america:
    "south america,brazil,rio de janeiro,sao paulo,amazon rainforest,amazon river,argentina,buenos aires,patagonia,mendoza,peru,lima,cusco,machu picchu,inca trail,huacachina,atacama,easter island,colombia,bogota,medellin,cartagena,ecuador,quito,galapagos,bolivia,la paz,uyuni,salar de uyuni,venezuela,angel falls,uruguay,montevideo,paraguay,guyana,suriname,iguazu,iguacu,tierra del fuego,ushuaia",
  oceania:
    "oceania,australia,melbourne,brisbane,gold coast,great barrier reef,cairns,uluru,tasmania,new zealand,auckland,queenstown,rotorua,milford sound,fiji,bora bora,tahiti,french polynesia,samoa,tonga,vanuatu,papua new guinea,guam,palau",
  antarctica: "antarctica,antarctic,south pole,drake passage",
};

/**
 * Names that are also ordinary words or first names: they count only when
 * written with a capital letter ("Turkey", not "a turkey dinner").
 */
const CAPITALISED: Record<ContinentKey, string[]> = {
  asia: ["Turkey", "China", "Jordan", "Georgia"],
  europe: ["Nice", "Florence", "Split", "Valencia", "Sofia", "Bath"],
  africa: ["Mali", "Niger", "Chad", "Togo", "Guinea", "Congo"],
  north_america: ["Panama", "Austin", "Phoenix", "America"],
  south_america: ["Chile", "Rio", "Santiago", "Amazon"],
  oceania: ["Sydney", "Perth", "Adelaide", "Wellington"],
  antarctica: [],
};

/** Lower case, accents off, everything but letters a space, padded so whole words can be found. */
function normalise(text: string): string {
  const plain = text.normalize("NFD").replace(/[̀-ͯ]/g, "");
  return ` ${plain.toLowerCase().replace(/[^a-z]+/g, " ").trim()} `;
}

const LOOKUP: Array<{ continent: ContinentKey; place: string }> = (Object.keys(PLACES) as ContinentKey[]).flatMap((continent) =>
  PLACES[continent]
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((place) => ({ continent, place: ` ${place} ` })),
);

/** The continents a piece of text names. "South America" is not read as America. */
export function continentsIn(text: string): Set<ContinentKey> {
  const out = new Set<ContinentKey>();
  if (!text.trim()) return out;
  const flat = normalise(text);
  for (const { continent, place } of LOOKUP) if (flat.includes(place)) out.add(continent);
  const plain = text.normalize("NFD").replace(/[̀-ͯ]/g, "");
  for (const continent of Object.keys(CAPITALISED) as ContinentKey[]) {
    for (const name of CAPITALISED[continent]) {
      const pattern = name === "America" ? /(?<!(South|Latin|Central)\s)\bAmerica\b/ : new RegExp(`\\b${name}\\b`);
      if (pattern.test(plain)) out.add(continent);
    }
  }
  return out;
}

export interface FunPlace {
  id: string;
  parentId: string | null;
  title: string;
  description: string | null;
  note?: string | null;
  doneOn: string | null;
}

/** The continents the finished things on the Fun tab name. */
export function visitedContinents(items: FunPlace[]): Set<ContinentKey> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const textOf = (i: FunPlace) => [i.title, i.description ?? "", i.note ?? ""].join(" · ");
  const out = new Set<ContinentKey>();
  for (const item of items) {
    if (!item.doneOn) continue;
    const parent = item.parentId ? byId.get(item.parentId) : undefined;
    for (const c of continentsIn(`${textOf(item)} · ${parent ? textOf(parent) : ""}`)) out.add(c);
  }
  return out;
}

export function isContinent(value: unknown): value is ContinentKey {
  return typeof value === "string" && CONTINENTS.some((c) => c.key === value);
}
