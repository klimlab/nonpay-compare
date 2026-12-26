// api/nonpayment.js
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default async function handler(req, res) {
  const { ykiho, debug } = req.query;
  const isDebug = debug === '1';

  if (!ykiho) {
    return res.status(400).json({ error: '요양기호(ykiho)가 필요합니다.' });
  }

  const serviceKey = (process.env.DATA_GO_KR_KEY || '').trim();
  const endpoint = 'https://apis.data.go.kr/B551182/nonPaymentDamtInfoService/getNonPaymentItemHospDtlList';
  const numOfRows = 500;

  async function fetchPage(pageNo, retries = 3) {
    const url = new URL(endpoint);
    url.searchParams.set('serviceKey', serviceKey);
    url.searchParams.set('ykiho', ykiho);
    url.searchParams.set('pageNo', String(pageNo));
    url.searchParams.set('numOfRows', String(numOfRows));
    url.searchParams.set('_type', 'json');

    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const response = await fetch(url.toString());
        const text = await response.text();

        if (text.trim().startsWith('<')) {
          if (attempt < retries) {
            await sleep(400 * attempt);
            continue;
          }
          return { rawXml: text.slice(0, 400) };
        }

        const data = JSON.parse(text);
        const errCode = data?.OpenAPI_ServiceResponse?.cmmMsgHeader?.returnReasonCode;
        if (errCode && attempt < retries) {
          await sleep(400 * attempt);
          continue;
        }
        return data;
      } catch (e) {
        if (attempt < retries) await sleep(400 * attempt);
        else throw e;
      }
    }
  }

  try {
    const firstData = await fetchPage(1);

    if (isDebug) {
      return res.status(200).json({
        hasKey: Boolean(serviceKey),
        keyLength: serviceKey.length,
        rawFirstPage: firstData,
      });
    }

    const body = firstData?.response?.body;
    const totalCount = Number(body?.totalCount || 0);
    const totalPages = Math.ceil(totalCount / numOfRows);

    const extractItems = (data) => {
      const raw = data?.response?.body?.items?.item;
      return Array.isArray(raw) ? raw : raw ? [raw] : [];
    };

    let allRawItems = extractItems(firstData);

    // 2페이지 이상이 있으면 2페이지씩 나누어 안전하게 조회
    if (totalPages > 1) {
      for (let p = 2; p <= totalPages; p += 2) {
        const batch = [fetchPage(p)];
        if (p + 1 <= totalPages) batch.push(fetchPage(p + 1));
        const results = await Promise.all(batch);
        results.forEach((pageData) => {
          allRawItems = allRawItems.concat(extractItems(pageData));
        });
      }
    }

    const items = allRawItems.map((item) => ({
      code: item.npayCd || '-',
      stdName: item.npayKorNm || '-',
      hospName: item.yadmNpayCdNm || '-',
      price: Number(item.curAmt || 0),
      startDate: item.adtFrDd || '-',
    }));

    // 데이터가 정상 수집된 경우에만 24시간 Vercel 서버 캐시 적용
    if (items.length > 0) {
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=3600');
    }

    return res.status(200).json({ totalCount, count: items.length, items });
  } catch (err) {
    return res.status(500).json({ error: '비급여 내역 조회 실패', detail: err.message });
  }
}
