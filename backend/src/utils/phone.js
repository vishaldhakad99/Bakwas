/**
 * Shared phone number normalization and regex-safety helpers.
 */

/**
 * Normalizes a country code and local mobile number into E.164-style parts.
 * Strips non-digit characters and leading zeroes from the local number.
 *
 * @param {string} countryCode - Country calling code (e.g. "+91" or "91").
 * @param {string} mobileNumber - Local mobile number string.
 * @returns {{ cleanCountry: string, cleanMobile: string, formattedPhone: string }}
 */
export const normalizePhone = (countryCode = '+91', mobileNumber = '') => {
  const trimmedCode = String(countryCode).trim();
  const cleanCountry = trimmedCode.startsWith('+') ? trimmedCode : `+${trimmedCode}`;
  const cleanMobile = String(mobileNumber).trim().replace(/\D/g, '').replace(/^0+/, '');

  return {
    cleanCountry,
    cleanMobile,
    formattedPhone: `${cleanCountry}${cleanMobile}`
  };
};

/**
 * Parses a raw phone input that may or may not include a leading "+".
 *
 * @param {string} rawPhone - User-entered phone number.
 * @param {string} fallbackCountryCode - Country code to prepend when "+" is absent.
 * @returns {string} Normalized phone number with leading "+".
 */
export const parseRawPhone = (rawPhone = '', fallbackCountryCode = '+91') => {
  const trimmed = String(rawPhone).trim();
  const cleanDigits = trimmed.replace(/\D/g, '').replace(/^0+/, '');

  if (trimmed.startsWith('+')) {
    return `+${cleanDigits}`;
  }

  const { cleanCountry } = normalizePhone(fallbackCountryCode, '');
  return `${cleanCountry}${cleanDigits}`;
};

/**
 * Escapes special regular expression metacharacters in user search queries
 * to prevent ReDoS or invalid MongoDB $regex errors.
 *
 * @param {string} input - Raw search string.
 * @returns {string} Regex-safe escaped string.
 */
export const escapeRegex = (input = '') => {
  return String(input).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};
