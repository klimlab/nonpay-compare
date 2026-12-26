// api/login.js
export default function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const { id, password } = req.body || {};
  const validId = process.env.ADMIN_ID || 'admin';
  const validPw = process.env.ADMIN_PASSWORD || '1234';

  if (id === validId && password === validPw) {
    return res.status(200).json({ ok: true });
  }
  return res.status(401).json({ ok: false, error: '아이디 또는 비밀번호가 일치하지 않습니다.' });
}
