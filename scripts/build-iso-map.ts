/**
 * Reads public/data/countries-110m.json and emits data/iso-locatable.json
 * mapping ISO alpha-2 → { isoNumeric, repPoint: [lng, lat] }.
 *
 * The Natural Earth dataset embedded in world-atlas uses ISO numeric IDs.
 * We translate to alpha-2 using a built-in country-list map computed from
 * Natural Earth properties (the geometries carry `properties.name`, but
 * not alpha-2). To stay dep-free, we hand-maintain a numeric → alpha-2
 * lookup for the ~177 entries world-atlas ships.
 *
 * Run: pnpm tsx scripts/build-iso-map.ts
 * Also chained from `pnpm build` via package.json.
 */
import * as fs from "fs";
import * as path from "path";
import { feature } from "topojson-client";
import type { FeatureCollection, Feature, MultiPolygon, Polygon } from "geojson";
import { geoCentroid, geoArea } from "d3-geo";

// ISO numeric (zero-padded 3-digit) → ISO alpha-2.
// Covers every entity world-atlas 110m ships. Generated once; commit with code.
const NUMERIC_TO_ALPHA2: Record<string, string> = {
  "004":"AF","008":"AL","012":"DZ","016":"AS","020":"AD","024":"AO","028":"AG","031":"AZ","032":"AR","036":"AU",
  "040":"AT","044":"BS","048":"BH","050":"BD","051":"AM","052":"BB","056":"BE","060":"BM","064":"BT","068":"BO",
  "070":"BA","072":"BW","076":"BR","084":"BZ","090":"SB","092":"VG","096":"BN","100":"BG","104":"MM","108":"BI",
  "112":"BY","116":"KH","120":"CM","124":"CA","132":"CV","136":"KY","140":"CF","144":"LK","148":"TD","152":"CL",
  "156":"CN","158":"TW","170":"CO","174":"KM","178":"CG","180":"CD","188":"CR","191":"HR","192":"CU","196":"CY",
  "203":"CZ","204":"BJ","208":"DK","212":"DM","214":"DO","218":"EC","222":"SV","226":"GQ","231":"ET","232":"ER",
  "233":"EE","242":"FJ","246":"FI","250":"FR","262":"DJ","266":"GA","268":"GE","270":"GM","275":"PS","276":"DE",
  "288":"GH","292":"GI","296":"KI","300":"GR","304":"GL","308":"GD","320":"GT","324":"GN","328":"GY","332":"HT",
  "340":"HN","344":"HK","348":"HU","352":"IS","356":"IN","360":"ID","364":"IR","368":"IQ","372":"IE","376":"IL",
  "380":"IT","384":"CI","388":"JM","392":"JP","398":"KZ","400":"JO","404":"KE","408":"KP","410":"KR","414":"KW",
  "417":"KG","418":"LA","422":"LB","426":"LS","428":"LV","430":"LR","434":"LY","438":"LI","440":"LT","442":"LU",
  "450":"MG","454":"MW","458":"MY","462":"MV","466":"ML","470":"MT","478":"MR","480":"MU","484":"MX","492":"MC",
  "496":"MN","498":"MD","499":"ME","504":"MA","508":"MZ","512":"OM","516":"NA","520":"NR","524":"NP","528":"NL",
  "540":"NC","548":"VU","554":"NZ","558":"NI","562":"NE","566":"NG","578":"NO","585":"PW","586":"PK","591":"PA",
  "598":"PG","600":"PY","604":"PE","608":"PH","616":"PL","620":"PT","624":"GW","626":"TL","630":"PR","634":"QA",
  "642":"RO","643":"RU","646":"RW","662":"LC","670":"VC","678":"ST","682":"SA","686":"SN","688":"RS","690":"SC",
  "694":"SL","702":"SG","703":"SK","704":"VN","705":"SI","706":"SO","710":"ZA","716":"ZW","724":"ES","728":"SS",
  "729":"SD","740":"SR","748":"SZ","752":"SE","756":"CH","760":"SY","762":"TJ","764":"TH","768":"TG","776":"TO",
  "780":"TT","784":"AE","788":"TN","792":"TR","795":"TM","798":"TV","800":"UG","804":"UA","807":"MK","818":"EG",
  "826":"GB","834":"TZ","840":"US","854":"BF","858":"UY","860":"UZ","862":"VE","882":"WS","887":"YE","894":"ZM",
  // Special sovereignty IDs that world-atlas uses
  "-99":"XK", // Kosovo (Natural Earth uses -99 for unrecognized; treat as XK)
};

interface IsoLocatable {
  isoNumeric: string;
  repPoint: [number, number]; // [lng, lat]
}

async function main() {
  const topoPath = path.join(process.cwd(), "public/data/countries-110m.json");
  const topo = JSON.parse(fs.readFileSync(topoPath, "utf-8"));
  const fc = feature(topo, topo.objects.countries) as unknown as FeatureCollection<Polygon | MultiPolygon>;

  const out: Record<string, IsoLocatable> = {};

  for (const f of fc.features) {
    const id = String(f.id ?? "").padStart(3, "0").replace(/^00-/, "-"); // handle "-99"
    const numericKey = id.startsWith("-") ? id : id.padStart(3, "0");
    const alpha2 = NUMERIC_TO_ALPHA2[numericKey];
    if (!alpha2) continue;

    // Representative point: for multi-island countries, geoCentroid can fall in the
    // ocean. Use centroid of the largest polygon by area instead.
    let rep: [number, number];
    if (f.geometry.type === "MultiPolygon") {
      let largest: Feature<Polygon> | null = null;
      let largestArea = -Infinity;
      for (const coords of f.geometry.coordinates) {
        const sub: Feature<Polygon> = { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: coords } };
        const a = geoArea(sub);
        if (a > largestArea) { largestArea = a; largest = sub; }
      }
      rep = geoCentroid(largest!) as [number, number];
    } else {
      rep = geoCentroid(f) as [number, number];
    }

    out[alpha2] = { isoNumeric: numericKey, repPoint: rep };
  }

  const outPath = path.join(process.cwd(), "data/iso-locatable.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(`Wrote ${Object.keys(out).length} entries to ${outPath}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
