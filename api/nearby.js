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

function calcDistance(lat1, lng1, lat2, lng2) {
  if (!lat2 || !lng2) return 999999;
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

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
      if (text.trim().startsWith('<')) {
        if (attempt < retries) { await sleep(350 * attempt); continue; }
        return [];
      }

      const data = JSON.parse(text);
      if (data?.OpenAPI_ServiceResponse?.cmmMsgHeader) {
        if (attempt < retries) { await sleep(350 * attempt); continue; }
        return [];
      }

      const raw = data?.response?.body?.items?.item;
      const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];
      return arr.map((h) => {
        const lat = Number(h.YPos || h.yPos || 0);
        const lng = Number(h.XPos || h.xPos || 0);
        return {
          name: h.yadmNm,
          type: h.clCdNm,
          clCd: String(h.clCd),
          addr: h.addr,
          ykiho: h.ykiho,
          lat,
          lng,
          distance: h.distance ? Math.round(Number(h.distance)) : calcDistance(CENTER.yPos, CENTER.xPos, lat, lng),
        };
      });
    } catch {
      if (attempt < retries) await sleep(350 * attempt);
    }
  }
  return [];
}

export default async function handler(req, res) {
  const { mode = 'radius', radius = '20000' } = req.query;

  try {
    if (mode === 'preset') {
      const results = await Promise.all(
        PRESET_NAMES.map((name) => fetchHospitals({ yadmNm: name, numOfRows: 5, pageNo: 1 }))
      );

      const hospitals = results
        .map((list) => list.find((h) => h.clCd === '01' || h.clCd === '11') || list[0])
        .filter(Boolean);

      if (hospitals.length > 0) {
        res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=3600');
      }
      return res.status(200).json({ center: CENTER, hospitals });
    }

    // 주변 반경 조회: clCd 대신 zipCd=2010(종합병원 이상) 사용
    const list = await fetchHospitals({
      xPos: CENTER.xPos,
      yPos: CENTER.yPos,
      radius,
      zipCd: '2010',
      numOfRows: 50,
      pageNo: 1,
    });

    const hospitals = list.sort((a, b) => a.distance - b.distance);

    if (hospitals.length > 0) {
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=3600');
    }
    return res.status(200).json({ center: CENTER, radius: Number(radius), hospitals });
  } catch (err) {
    return res.status(500).json({ error: '주변 병원 조회 실패', detail: err.message });
  }
}
