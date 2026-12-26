
// api/nearby.js
const CENTER = {
  name: '용인세브란스병원',
  xPos: 127.1487, // 경도
  yPos: 37.2710,  // 위도
};

// 초기 기본 비교군 키워드
const PRESET_NAMES = [
  '용인세브란스병원',
  '아주대학교병원',
  '분당서울대학교병원',
  '성빈센트병원',
  '동탄성심병원',
  '분당차병원',
];

async function fetchHospitals(params) {
  const url = new URL('https://apis.data.go.kr/B551182/hospInfoServicev2/getHospBasisList');
  url.searchParams.set('serviceKey', process.env.DATA_GO_KR_KEY);
  url.searchParams.set('_type', 'json');
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, String(v)));

  const res = await fetch(url.toString());
  const data = await res.json();
  const raw = data?.response?.body?.items?.item;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];

  return list.map((h) => ({
    name: h.yadmNm,
    type: h.clCdNm,
    clCd: h.clCd,
    addr: h.addr,
    ykiho: h.ykiho,
    lat: Number(h.YPos || h.yPos || 0),
    lng: Number(h.XPos || h.xPos || 0),
    distance: h.distance ? Math.round(Number(h.distance)) : null,
  }));
}

export default async function handler(req, res) {
  const { mode = 'radius', radius = '15000' } = req.query;

  try {
    // 1) 기본 프리셋 6개 병원 조회
    if (mode === 'preset') {
      const results = await Promise.all(
        PRESET_NAMES.map((name) => fetchHospitals({ yadmNm: name, numOfRows: 5, pageNo: 1 }))
      );
      // 각 검색어별 상급종합(01) 또는 종합병원(11) 우선 매칭
      const hospitals = results
        .map((list) => list.find((h) => h.clCd === '01' || h.clCd === '11') || list[0])
        .filter(Boolean);

      return res.status(200).json({ center: CENTER, hospitals });
    }

    // 2) 용인세브란스 중심 반경 내 상급종합(01) + 종합병원(11) 조회
    const [tertiary, general] = await Promise.all([
      fetchHospitals({
        xPos: CENTER.xPos,
        yPos: CENTER.yPos,
        radius,
        clCd: '01', // 상급종합
        numOfRows: 50,
        pageNo: 1,
      }),
      fetchHospitals({
        xPos: CENTER.xPos,
        yPos: CENTER.yPos,
        radius,
        clCd: '11', // 종합병원
        numOfRows: 50,
        pageNo: 1,
      }),
    ]);

    // 중복 제거 및 거리순 정렬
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
