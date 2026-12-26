export default async function handler(req, res) {
  const { ykiho, pageNo = '1', numOfRows = '500' } = req.query;
  if (!ykiho) {
    return res.status(400).json({ error: '요양기호(ykiho)가 필요합니다.' });
  }

  const serviceKey = process.env.DATA_GO_KR_KEY; // Decoding 키 사용
  const url = new URL('https://apis.data.go.kr/B551182/nonPaymentDamtInfoService/getNonPaymentItemHospDtlList');
  url.searchParams.set('serviceKey', serviceKey);
  url.searchParams.set('ykiho', ykiho);
  url.searchParams.set('pageNo', pageNo);
  url.searchParams.set('numOfRows', numOfRows);
  url.searchParams.set('_type', 'json');

  try {
    const response = await fetch(url.toString());
    const data = await response.json();

    const body = data?.response?.body;
    const rawItems = body?.items?.item;
    const list = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];

    const items = list.map((item) => ({
      code: item.npayCd || '-',               // 비급여 분류코드
      stdName: item.npayKorNm || '-',         // 심평원 표준 항목명
      hospName: item.yadmNpayCdNm || '-',     // 병원 자체 항목명
      price: Number(item.curAmt || 0),        // 현재 금액
      startDate: item.adtFrDd || '-',         // 적용 시작일
    }));

    return res.status(200).json({
      totalCount: body?.totalCount || items.length,
      items,
    });
  } catch (err) {
    return res.status(500).json({ error: '비급여 내역 조회 실패', detail: err.message });
  }
}
