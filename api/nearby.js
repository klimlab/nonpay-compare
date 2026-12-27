// api/nearby.js
const CENTER = {
  name: '용인세브란스병원',
  xPos: 127.1487,
  yPos: 37.2710,
};

const PRESET_KEYWORDS = ['용인세브란스', '아주대', '분당서울대', '성빈센트', '동탄성심', '분당차'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 두 좌표 간 직선거리(m) 계산 (Haversine 공식)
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

async function fetchBySido(clCd, retries = 3) {
  const key = (process.env.DATA_GO_KR_KEY || '').trim();
  const url = new URL('https://apis.data.go.kr/B551182/hospInfoServicev2/getHospBasisList');
  url.searchParams.set('serviceKey', key);
  url.searchParams.set('_type', 'json');
  url.searchParams.set('sidoCd', '310000'); // 경기도
  url.searchParams.set('clCd', clCd);
  url.searchParams.set('numOfRows', '100');
  url.searchParams.set('pageNo', '1');

  let lastError = null;

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url.toString());
      const text = await res.text();

      if (text.trim().startsWith('<')) {
        lastError = { status: res.status, rawXml: text.slice(0, 300) };
        if (attempt < retries) { await sleep(400 * attempt); continue; }
        return { list: [], error: lastError };
      }

      const data = JSON.parse(text);
      const errHeader = data?.OpenAPI_ServiceResponse?.cmmMsgHeader;
      if (errHeader) {
        lastError = errHeader;
        if (attempt < retries) { await sleep(400 * attempt); continue; }
        return { list: [], error: lastError };
      }

      const raw = data?.response?.body?.items?.item;
      const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];
      const list = arr.map((h) => {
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
          distance: calcDistance(CENTER.yPos, CENTER.xPos, lat, lng),
        };
      });
      return { list, error: list.length === 0 ? data : null };
    } catch (e) {
      lastError = e.message;
      if (attempt < retries) await sleep(400 * attempt);
    }
  }
  return { list: [], error: lastError };
}

export default async function handler(req, res) {
  const { mode = 'radius', radius = '20000' } = req.query;

  try {
    // 경기도 상급종합(01) + 종합병원(11) 딱 2번 호출
    const [tertiary, general] = await Promise.all([
      fetchBySido('01'),
      fetchBySido('11'),
    ]);

    const map = new Map();
    [...tertiary.list, ...general.list].forEach((h) => map.set(h.ykiho, h));
    let hospitals = Array.from(map.values()).sort((a, b) => a.distance - b.distance);

    if (mode === 'preset') {
      hospitals = hospitals.filter((h) =>
        PRESET_KEYWORDS.some((kw) => h.name.includes(kw))
      );
    } else {
      const maxDist = Number(radius) || 20000;
      hospitals = hospitals.filter((h) => h.distance <= maxDist);
    }

    if (hospitals.length > 0) {
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=3600');
      return res.status(200).json({ center: CENTER, hospitals });
    }

    return res.status(200).json({
      center: CENTER,
      hospitals: [],
      debugError: {
        tertiaryError: tertiary.error,
        generalError: general.error,
        totalBeforeFilter: map.size,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: '주변 병원 조회 실패', detail: err.message });
  }
}
