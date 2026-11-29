const crypto = require('crypto');

/**
 * CoovaChilli / ChilliSpot UAM CHAP challenge-response computation.
 * Used by Cudy WR1500 Captive Portal (Profile: Manual).
 *
 * 1. Convert hex `challenge` to bytes.
 * 2. If `uamSecret` is set: chapChallenge = MD5(challengeBytes + uamSecret).
 *    Otherwise: chapChallenge = challengeBytes.
 * 3. response = MD5(0x00 + password + chapChallenge) as hex string.
 */
function computeChilliChapResponse(challengeHex, password, uamSecret = '') {
  const challengeBuf = Buffer.from(challengeHex, 'hex');
  const chapChallenge = uamSecret
    ? crypto.createHash('md5').update(Buffer.concat([challengeBuf, Buffer.from(uamSecret, 'utf8')])).digest()
    : challengeBuf;

  const response = crypto
    .createHash('md5')
    .update(Buffer.concat([Buffer.from([0x00]), Buffer.from(password, 'utf8'), chapChallenge]))
    .digest('hex');

  return response;
}

function buildChilliLogonUrl({ uamip, uamport, challenge, username, password, uamSecret, userurl }) {
  const response = computeChilliChapResponse(challenge, password, uamSecret);
  const port = uamport || '3990';
  const params = new URLSearchParams({
    username,
    response,
  });
  if (userurl) params.set('userurl', userurl);
  return `http://${uamip}:${port}/logon?${params.toString()}`;
}

module.exports = {
  computeChilliChapResponse,
  buildChilliLogonUrl,
};
