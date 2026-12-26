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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchHospitals(params, retries = 3) {
  const key = (process.env.DATA_GO_KR_KEY || '').trim();
  const url = new URL('https://apis.data.go.kr/B551182/hospInfoServicev2/getHospBasisList');
  url.searchParams.set('serviceKey', key);
  url.searchParams.set('_type', 'json');
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, String(v)));

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url.toString());
      const text = await res.text();
      const data = JSON.parse(text);

      // 심평원 일시적 타임아웃(05) 응답 시 재시도
      const errCode = data?.OpenAPI_ServiceResponse?.cmmMsgHeader?.returnReasonCode;
      if (errCode) {
        if (attempt < retries) {
          await sleep(400 * attempt);
          continue;
        }
        return [];
      }

      const raw = data?.response?.body?.items?.item;
      const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];

      return arr.map((h) => ({
        name: h.yadmNm,
        type: h.clCdNm,
        clCd: String(h.clCd),
        addr: h.addr,
        ykiho: h.ykiho,
        lat: Number(h.YPos || h.yPos || 0),
        lng: Number(h.XPos || h.xPos || 0),
        distance: h.distance ? Math.round(Number(h.distance)) : null,
      }));
    } catch {
      if (attempt < retries) await sleep(400 * attempt);
    }
  }
  return [];
}

export default async function handler(req, res) {
  const { mode = 'radius', radius = '15000' } = req.query;

  try {
    if (mode === 'preset') {
      // 동시 과부하 방지를 위해 2개씩 나누어 호출
      const hospitals = [];
      for (let i = 0; i < PRESET_NAMES.length; i += 2) {
        const batch = PRESET_NAMES.slice(i, i + 2);
        const results = await Promise.all(
          batch.map((name) => fetchHospitals({ yadmNm: name, numOfRows: 5, pageNo: 1 }))
        );
        results.forEach((list) => {
          const picked = list.find((h) => h.clCd === '01' || h.clCd === '11') || list[0];
          if (picked) hospitals.push(picked);
        });
      }

      return res.status(200).json({ center: CENTER, hospitals });
    }

    const [tertiary, general] = await Promise.all([
      fetchHospitals({ xPos: CENTER.xPos, yPos: CENTER.yPos, radius, clCd: '01', numOfRows: 50, pageNo: 1 }),
      fetchHospitals({ xPos: CENTER.xPos, yPos: CENTER.yPos, radius, clCd: '11', numOfRows: 50, pageNo: 1 }),
    ]);

    const map = new Map();
    [...tertiary, ...general].forEach((h) => map.set(h.ykiho, h));
    const hospitals = Array.from(map.values()).sort(
      (a, b) => (a.distance ?? 999999) - (b.distance ?? 999999)
    );

    return res.status(200).json({ center: CENTER, radius: Number(radius), hospitals });
  } catch (err) {
    return res.status(500).json({ error: '주변 병원 조회 실패', detail: err.message });
  }
}
