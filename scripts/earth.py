"""Build src/engine/earthdata.ts, the map of the real Earth, from open data.

    python3 scripts/earth.py <folder>

The folder holds:
  ne_50m_admin_0_countries.json, ne_50m_land.json, ne_50m_lakes.json, ne_50m_populated_places_simple.json, rivers.json
      Natural Earth, public domain (rivers = ne_50m_rivers_lake_centerlines_scale_rank)
  tiles/<x>_<y>.png
      Terrain Tiles, zoom 3, https://registry.opendata.aws/terrain-tiles/ (elevation-tiles-prod/terrarium/3/x/y.png)
  climate.png
      Koeppen-Geiger zones after Kottek and Rubel, kmz_int_reshape.png in the BSD-licensed Python package kgcpy
"""
import json, sys
import numpy as np
from PIL import Image, ImageDraw
Image.MAX_IMAGE_PIXELS = None
D = sys.argv[1].rstrip('/') + '/'; F = 10; W, H = 360 * F, 180 * F
A = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_'
load = lambda n: json.load(open(D + n))['features']
def rings(g): return [] if not g else g['coordinates'] if g['type'] == 'Polygon' else [r for p in g['coordinates'] for r in [p]] if g['type'] == 'MultiPolygon' else []
def fill(img, geom, v, hole=0):
    d = ImageDraw.Draw(img); polys = [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates']
    for p in polys:
        for k, r in enumerate(p):
            pts = [((x + 180) * F, (90 - y) * F) for x, y in (q[:2] for q in r)]
            if len(pts) > 2: d.polygon(pts, fill=v if k == 0 else hole)

# --- land, without the great lakes
land = Image.new('L', (W, H), 0)
for f in load('ne_50m_land.json'): fill(land, f['geometry'], 1)
lakes = Image.new('L', (W, H), 0)
for f in load('ne_50m_lakes.json'):
    if f['geometry'] and (f['properties'].get('scalerank') or 9) <= 1: fill(lakes, f['geometry'], 1)
land = np.array(land) * (1 - np.array(lakes))
share = land.reshape(180, F, 360, F).mean((1, 3)); dry = share >= 0.45

# --- countries. Dependencies belong to their sovereign; the rest is as Natural Earth draws it.
SHORT = {'United States of America': 'United States', 'Dem. Rep. Congo': 'DR Congo', 'Central African Rep.': 'Central Africa', 'Dominican Rep.': 'Dominicana', 'Bosnia and Herz.': 'Bosnia', 'Czechia': 'Czechia', 'eSwatini': 'Eswatini', 'S. Sudan': 'South Sudan', 'W. Sahara': 'Western Sahara', 'N. Cyprus': 'Northern Cyprus', 'Papua New Guinea': 'Papua New Guinea', "Côte d'Ivoire": 'Ivory Coast', 'Macedonia': 'North Macedonia'}
ADJ = dict(x.split(':') for x in '''Afghanistan:Afghans|Albania:Albanians|Algeria:Algerians|Angola:Angolans|Argentina:Argentines|Armenia:Armenians|Australia:Australians|Austria:Austrians|Azerbaijan:Azerbaijanis|Bangladesh:Bangladeshis|Belarus:Belarusians|Belgium:Belgians|Belize:Belizeans|Benin:Beninese|Bhutan:Bhutanese|Bolivia:Bolivians|Bosnia:Bosnians|Botswana:Botswanans|Brazil:Brazilians|Brunei:Bruneians|Bulgaria:Bulgarians|Burkina Faso:Burkinabe|Burundi:Burundians|Cambodia:Cambodians|Cameroon:Cameroonians|Canada:Canadians|Central Africa:Central Africans|Chad:Chadians|Chile:Chileans|China:Chinese|Colombia:Colombians|Congo:Congolese|Costa Rica:Costa Ricans|Croatia:Croatians|Cuba:Cubans|Cyprus:Cypriots|Czechia:Czechs|DR Congo:Congolese|Denmark:Danes|Djibouti:Djiboutians|Dominicana:Dominicans|Ecuador:Ecuadorians|Egypt:Egyptians|El Salvador:Salvadorans|Eq. Guinea:Equatoguineans|Eritrea:Eritreans|Estonia:Estonians|Eswatini:Swazi|Ethiopia:Ethiopians|Fiji:Fijians|Finland:Finns|France:French|Gabon:Gabonese|Gambia:Gambians|Georgia:Georgians|Germany:Germans|Ghana:Ghanaians|Greece:Greeks|Guatemala:Guatemalans|Guinea:Guineans|Guinea-Bissau:Bissau-Guineans|Guyana:Guyanese|Haiti:Haitians|Honduras:Hondurans|Hungary:Hungarians|Iceland:Icelanders|India:Indians|Indonesia:Indonesians|Iran:Iranians|Iraq:Iraqis|Ireland:Irish|Israel:Israelis|Italy:Italians|Ivory Coast:Ivorians|Jamaica:Jamaicans|Japan:Japanese|Jordan:Jordanians|Kazakhstan:Kazakhs|Kenya:Kenyans|Kosovo:Kosovars|Kuwait:Kuwaitis|Kyrgyzstan:Kyrgyz|Laos:Laotians|Latvia:Latvians|Lebanon:Lebanese|Lesotho:Basotho|Liberia:Liberians|Libya:Libyans|Lithuania:Lithuanians|Madagascar:Malagasy|Malawi:Malawians|Malaysia:Malaysians|Mali:Malians|Mauritania:Mauritanians|Mexico:Mexicans|Moldova:Moldovans|Mongolia:Mongolians|Montenegro:Montenegrins|Morocco:Moroccans|Mozambique:Mozambicans|Myanmar:Burmese|Namibia:Namibians|Nepal:Nepalis|Netherlands:Dutch|New Zealand:New Zealanders|Nicaragua:Nicaraguans|Niger:Nigeriens|Nigeria:Nigerians|North Korea:North Koreans|North Macedonia:Macedonians|Northern Cyprus:Cypriots|Norway:Norwegians|Oman:Omanis|Pakistan:Pakistanis|Palestine:Palestinians|Panama:Panamanians|Papua New Guinea:Papua New Guineans|Paraguay:Paraguayans|Peru:Peruvians|Philippines:Filipinos|Poland:Poles|Portugal:Portuguese|Qatar:Qataris|Romania:Romanians|Russia:Russians|Rwanda:Rwandans|Saudi Arabia:Saudis|Senegal:Senegalese|Serbia:Serbs|Sierra Leone:Sierra Leoneans|Slovakia:Slovaks|Slovenia:Slovenes|Solomon Is.:Solomon Islanders|Somalia:Somalis|Somaliland:Somalilanders|South Africa:South Africans|South Korea:South Koreans|South Sudan:South Sudanese|Spain:Spaniards|Sri Lanka:Sri Lankans|Sudan:Sudanese|Suriname:Surinamese|Sweden:Swedes|Switzerland:Swiss|Syria:Syrians|Taiwan:Taiwanese|Tajikistan:Tajiks|Tanzania:Tanzanians|Thailand:Thais|Timor-Leste:Timorese|Togo:Togolese|Trinidad and Tobago:Trinidadians|Tunisia:Tunisians|Turkey:Turks|Turkmenistan:Turkmens|Uganda:Ugandans|Ukraine:Ukrainians|United Arab Emirates:Emiratis|United Kingdom:British|United States:Americans|Uruguay:Uruguayans|Uzbekistan:Uzbeks|Vanuatu:Ni-Vanuatu|Venezuela:Venezuelans|Vietnam:Vietnamese|Western Sahara:Sahrawis|Yemen:Yemenis|Zambia:Zambians|Zimbabwe:Zimbabweans'''.split('|'))
feats = [f for f in load('ne_50m_admin_0_countries.json') if f['properties']['NAME'] not in ('Antarctica', 'Siachen Glacier', 'Falkland Is.')]
main = {}
for f in feats:
    p = f['properties']
    if p['ADMIN'] == p['SOVEREIGNT'] or p['TYPE'] in ('Sovereign country', 'Disputed') or p['SOVEREIGNT'] not in main and p['TYPE'] == 'Sovereignty': main[p['SOVEREIGNT'] if p['TYPE'] != 'Disputed' else p['ADMIN']] = p
owner = lambda p: p['ADMIN'] if p['TYPE'] == 'Disputed' or p['ADMIN'] in main else p['SOVEREIGNT']
names = sorted({owner(f['properties']) for f in feats}); nid = {n: k + 1 for k, n in enumerate(names)}
nat = Image.new('I', (W, H), 0)
for f in sorted(feats, key=lambda f: -f['properties']['POP_EST']): fill(nat, f['geometry'], nid[owner(f['properties'])], nid[owner(f['properties'])])
nat = np.array(nat); box = np.zeros((180, 360), int)
for y in range(180):
    for x in range(360):
        q = nat[y * F:(y + 1) * F, x * F:(x + 1) * F].ravel(); q = q[q > 0]
        if dry[y, x] and len(q): box[y, x] = np.bincount(q).argmax()

# --- height, on the web map's projection
Z = np.zeros((2048, 2048), np.float32)
for x in range(8):
    for y in range(8): a = np.array(Image.open(f'{D}tiles/{x}_{y}.png').convert('RGB')).astype(np.float32); Z[y * 256:(y + 1) * 256, x * 256:(x + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
lat = 90 - (np.arange(H) + 0.5) / F; rad = np.radians(np.clip(lat, -85, 85)); row = np.clip(((1 - np.log(np.tan(rad) + 1 / np.cos(rad)) / np.pi) / 2 * 2048).astype(int), 0, 2047); colm = ((np.arange(W) + 0.5) / F / 360 * 2048).astype(int); T = Z[row][:, colm]
R = []
for y in range(180):
    for x in range(360):
        q = T[y * F:(y + 1) * F, x * F:(x + 1) * F]
        if dry[y, x]: h = q[land[y * F:(y + 1) * F, x * F:(x + 1) * F] > 0]; h = max(0, 0.5 * h.mean() + 0.5 * np.percentile(h, 80)) if y < 175 else 2600; R.append(A[8 + min(55, int(round(55 * (min(h, 5600) / 5600) ** 0.62)))])
        else: d = -float(np.mean(np.minimum(q, 0))); R.append(A[0 if d > 3500 else 1 if d > 1500 else 2 if d > 350 else 3])

# --- climate and the great rivers
K = np.array(Image.open(D + 'climate.png').resize((3600, 1800), 0)); riv = Image.new('1', (360, 180)); d = ImageDraw.Draw(riv)
for f in load('rivers.json'):
    if f['properties'].get('scalerank', 9) > 3 or not f['geometry']: continue
    for l in ([f['geometry']['coordinates']] if f['geometry']['type'] == 'LineString' else f['geometry']['coordinates']): d.line([(x + 180, 90 - y) for x, y in (q[:2] for q in l)], fill=1)
riv = np.array(riv); C = []
for y in range(180):
    for x in range(360):
        q = K[y * F:(y + 1) * F, x * F:(x + 1) * F].ravel(); q = q[q < 32]; k = int(np.bincount(q).argmax()) if len(q) else 0; C.append(A[(k if dry[y, x] else 0) + (32 if riv[y, x] and dry[y, x] else 0)])

# --- who and where
use = set(np.unique(box)) - {0}; regions = sorted({main[n]['SUBREGION'] for n in names if n in main}); cities = load('ne_50m_populated_places_simple.json'); a3 = {}
for f in feats: a3[f['properties']['ADM0_A3']] = nid[owner(f['properties'])]
places = []
for c in cities:
    p = c['properties']; k = a3.get(p['adm0_a3']) or a3.get(p['sov_a3'])
    if k: places.append((p['name'], round(p['latitude'], 1), round(p['longitude'], 1), k, max(1, round(p['pop_max'] / 1e4)), 1 if p['adm0cap'] else 0))
places.sort(key=lambda q: -q[4]); N = []; rows = []
for n in names: p = main.get(n) or next(f['properties'] for f in feats if owner(f['properties']) == n); s = SHORT.get(p['NAME'], p['NAME']); N.append((s, ADJ.get(s, s + ' people'), round(sum(f['properties']['POP_EST'] for f in feats if owner(f['properties']) == n) / 1e5) / 10, int(p['INCOME_GRP'][0]), regions.index(p['SUBREGION']), int(p['MAPCOLOR13']) - 1)); 
print('no word for the people of:', [n[0] for k, n in enumerate(N) if n[0] not in ADJ and k + 1 in use])
flat = box.ravel(); k = 0; run = ''
while k < len(flat):
    e = k
    while e < len(flat) and flat[e] == flat[k] and e - k < 4095: e += 1
    run += A[flat[k] >> 6] + A[flat[k] & 63] + A[(e - k) >> 6] + A[(e - k) & 63]; k = e
q = lambda s: json.dumps(s, ensure_ascii=False)
open('src/engine/earthdata.ts', 'w').write(f'''/**
 * The real Earth on a grid of one degree, row by row from the north-west. Made by scripts/earth.py. Do not edit by hand.
 * Borders, coasts, rivers and cities: Natural Earth (public domain), drawn as that dataset draws them. Heights: Terrain Tiles
 * (ETOPO1, GMTED2010, SRTM and others). Climate: Koeppen-Geiger zones after Kottek and Rubel, by way of kgcpy (BSD 3-Clause).
 */
/** Height: 0-3 deep to shallow sea, 8-63 land, (h / 5600 m) ^ 0.62 in 55 steps. */
export const RELIEF = '{"".join(R)}';
/** Climate zone 1-31, plus 32 where a great river runs. */
export const CLIMATE = '{"".join(C)}';
/** Countries, run by run: number, then length, two digits each. 0 is nobody's. */
export const REALMS = '{run}';
/** name, people, millions of people, income group 1 high - 5 low, region, map colour */
export const NATIONS: [string, string, number, number, number, number][] = [{",".join(f"[{q(a)},{q(b)},{c},{d},{e},{f}]" for a, b, c, d, e, f in N)}];
/** name, latitude, longitude, country, tens of thousands of people, 1 for a capital */
export const CITIES: [string, number, number, number, number, number][] = [{",".join(f"[{q(a)},{b},{c},{d},{e},{f}]" for a, b, c, d, e, f in places)}];
''')
print('land boxes', int(dry.sum()), 'countries on the grid', len(use), 'cities', len(places), 'runs', len(run) // 4)
