// api/nearby.js
const CENTER = {
  name: '용인세브란스병원',
  xPos: 127.1487,
  yPos: 37.2710,
};

const PRESET_NAMES = [
  '용인세브란스병원',
  '아주대학교병원',
  '분당서울대학교병원',
  '성빈센트병원',
  '동탄성심병원',
  '분당차병원',
];

async function fetchHospitals(params, debug = false) {
  const key = (process.env.DATA_GO_KR_KEY || '').trim();
  const url = new URL('https://apis.data.go.kr/B551182/hospInfoServicev2/getHospBasisList');
  url.searchParams.set('serviceKey', key);
  url.searchParams.set('_type', 'json');
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, String(v)));

  const res = await fetch(url.toString());
  const text = await res.text();

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { list: [], rawText: text.slice(0, 300) };
  }

  const raw = data?.response?.body?.items?.item;
  const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];

  const list = arr.map((h) => ({
    name: h.yadmNm,
    type: h.clCdNm,
    clCd: h.clCd,
    addr: h.addr,
    ykiho: h.ykiho,
    lat: Number(h.YPos || h.yPos || 0),
    lng: Number(h.XPos || h.xPos || 0),
    distance: h.distance ? Math.round(Number(h.distance)) : null,
  }));

  return debug ? { list, rawResponse: data } : { list };
}

export default async function handler(req, res) {
  const { mode = 'radius', radius = '15000', debug } = req.query;
  const isDebug = debug === '1';

  try {
    if (mode === 'preset') {
      const results = await Promise.all(
        PRESET_NAMES.map((name) => fetchHospitals({ yadmNm: name, numOfRows: 5, pageNo: 1 }, isDebug))
      );

      const hospitals = results
        .map((r) => r.list.find((h) => h.clCd === '01' || h.clCd === '11') || r.list[0])
        .filter(Boolean);

      if (isDebug) {
        return res.status(200).json({
          hasKey: Boolean(process.env.DATA_GO_KR_KEY),
          keyLength: (process.env.DATA_GO_KR_KEY || '').trim().length,
          sampleRaw: results[0],
          hospitals,
        });
      }

      return res.status(200).json({ center: CENTER, hospitals });
    }

    const [tertiary, general] = await Promise.all([
      fetchHospitals({ xPos: CENTER.xPos, yPos: CENTER.yPos, radius, clCd: '01', numOfRows: 50, pageNo: 1 }),
      fetchHospitals({ xPos: CENTER.xPos, yPos: CENTER.yPos, radius, clCd: '11', numOfRows: 50, pageNo: 1 }),
    ]);

    const map = new Map();
    [...tertiary.list, ...general.list].forEach((h) => map.set(h.ykiho, h));
    const hospitals = Array.from(map.values()).sort(
      (a, b) => (a.distance ?? 999999) - (b.distance ?? 999999)
    );

    return res.status(200).json({ center: CENTER, radius: Number(radius), hospitals });
  } catch (err) {
    return res.status(500).json({ error: '주변 병원 조회 실패', detail: err.message });
  }
}
