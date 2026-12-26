
export default async function handler(req, res) {
  const { ykiho } = req.query;
  if (!ykiho) {
    return res.status(400).json({ error: '요양기호(ykiho)가 필요합니다.' });
  }

  const serviceKey = process.env.DATA_GO_KR_KEY;
  const endpoint = 'https://apis.data.go.kr/B551182/nonPaymentDamtInfoService/getNonPaymentItemHospDtlList';
  const numOfRows = 500;

  async function fetchPage(pageNo) {
    const url = new URL(endpoint);
    url.searchParams.set('serviceKey', serviceKey);
    url.searchParams.set('ykiho', ykiho);
    url.searchParams.set('pageNo', String(pageNo));
    url.searchParams.set('numOfRows', String(numOfRows));
    url.searchParams.set('_type', 'json');

    const response = await fetch(url.toString());
    const text = await response.text();

    // 간혹 인증 오류 등으로 XML이 반환될 때 에러 메시지 확인용
    if (text.trim().startsWith('<')) {
      throw new Error(`API가 XML 오류를 반환했습니다: ${text.slice(0, 200)}`);
    }
    return JSON.parse(text);
  }

  try {
    // 1페이지 먼저 호출하여 전체 건수(totalCount) 파악
    const firstData = await fetchPage(1);
    const body = firstData?.response?.body;
    const totalCount = Number(body?.totalCount || 0);
    const totalPages = Math.ceil(totalCount / numOfRows);

    const extractItems = (data) => {
      const raw = data?.response?.body?.items?.item;
      return Array.isArray(raw) ? raw : raw ? [raw] : [];
    };

    let allRawItems = extractItems(firstData);

    // 2페이지 이상이 있으면 병렬로 나머지 페이지 전체 조회
    if (totalPages > 1) {
      const pagePromises = [];
      for (let p = 2; p <= totalPages; p++) {
        pagePromises.push(fetchPage(p));
      }
      const restPages = await Promise.all(pagePromises);
      restPages.forEach((pageData) => {
        allRawItems = allRawItems.concat(extractItems(pageData));
      });
    }

    const items = allRawItems.map((item) => ({
      code: item.npayCd || '-',           // 비급여 분류코드
      stdName: item.npayKorNm || '-',     // 심평원 표준 항목명
      hospName: item.yadmNpayCdNm || '-', // 병원 자체 항목명
      price: Number(item.curAmt || 0),    // 현재 금액
      startDate: item.adtFrDd || '-',     // 적용 시작일
    }));

    return res.status(200).json({ totalCount, count: items.length, items });
  } catch (err) {
    return res.status(500).json({ error: '비급여 내역 조회 실패', detail: err.message });
  }
}
