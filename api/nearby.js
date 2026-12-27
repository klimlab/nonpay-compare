// api/nearby.js
const CENTER = {
  name: '용인세브란스병원',
  xPos: 127.1487,
  yPos: 37.2710,
};

const PRESET_KEYWORDS = ['용인세브란스', '아주대', '분당서울대', '성빈센트', '동탄성심', '분당차'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchByRadius(clCd, radius = '20000', retries = 3) {
  const key = (process.env.DATA_GO_KR_KEY || '').trim();
  const url = new URL('https://apis.data.go.kr/B551182/hospInfoServicev2/getHospBasisList');
  url.searchParams.set('serviceKey', key);
  url.searchParams.set('_type', 'json');
  url.searchParams.set('xPos', String(CENTER.xPos));
  url.searchParams.set('yPos', String(CENTER.yPos));
  url.searchParams.set('radius', String(radius));
  url.searchParams.set('clCd', clCd);
  url.searchParams.set('numOfRows', '50');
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
      const list = arr.map((h) => ({
        name: h.yadmNm,
        type: h.clCdNm,
        clCd: String(h.clCd),
        addr: h.addr,
        ykiho: h.ykiho,
        lat: Number(h.YPos || h.yPos || 0),
        lng: Number(h.XPos || h.xPos || 0),
        distance: h.distance ? Math.round(Number(h.distance)) : null,
      }));
      return { list, error: null };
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
    const targetRadius = mode === 'preset' ? '20000' : radius;
    const [tertiary, general] = await Promise.all([
      fetchByRadius('01', targetRadius),
      fetchByRadius('11', targetRadius),
    ]);

    const map = new Map();
    [...tertiary.list, ...general.list].forEach((h) => map.set(h.ykiho, h));
    let hospitals = Array.from(map.values()).sort(
      (a, b) => (a.distance ?? 999999) - (b.distance ?? 999999)
    );

    if (mode === 'preset') {
      hospitals = hospitals.filter((h) =>
        PRESET_KEYWORDS.some((kw) => h.name.includes(kw))
      );
    }

    if (hospitals.length > 0) {
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=3600');
      return res.status(200).json({ center: CENTER, hospitals });
    }

    // 결과가 비어 있을 때만 원인 출력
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
