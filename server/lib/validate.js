const UA_PHONE_RE = /^\+380\d{9}$/;

function normalizePhone(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/[^\d]/g, '');
  let normalized = digits;
  if (normalized.startsWith('380')) normalized = '+' + normalized;
  else if (normalized.startsWith('0')) normalized = '+38' + normalized;
  else if (!normalized.startsWith('+')) normalized = '+' + normalized;
  return normalized;
}

function isValidUaPhone(raw) {
  const normalized = normalizePhone(raw);
  return !!normalized && UA_PHONE_RE.test(normalized);
}

function isValidName(raw) {
  if (!raw) return false;
  const trimmed = String(raw).trim();
  return trimmed.length >= 2 && trimmed.length <= 80;
}

module.exports = { normalizePhone, isValidUaPhone, isValidName };
