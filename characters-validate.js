'use strict';

const MAX_CHARACTERS = 5000;
const MAX_STRING = 500;
const MAX_ALT_CODES = 50;
const ALLOWED_KEYS = new Set(['char', 'name', 'code', 'category', 'altCodes']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeString(value, field) {
  if (typeof value !== 'string') {
    throw new Error(`Pole "${field}" musí být řetězec.`);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_STRING) {
    throw new Error(`Pole "${field}" je prázdné nebo příliš dlouhé (max ${MAX_STRING}).`);
  }
  return trimmed;
}

function sanitizeCharacter(item, index) {
  if (!isPlainObject(item)) {
    throw new Error(`Položka #${index} musí být objekt.`);
  }
  for (const key of Object.keys(item)) {
    if (!ALLOWED_KEYS.has(key)) {
      throw new Error(`Položka #${index} obsahuje nepovolený klíč "${key}".`);
    }
  }
  const out = {
    char: sanitizeString(item.char, 'char'),
    name: sanitizeString(item.name, 'name'),
    code: sanitizeString(item.code, 'code'),
    category: sanitizeString(item.category, 'category'),
  };
  if (item.altCodes !== undefined) {
    if (!Array.isArray(item.altCodes)) {
      throw new Error(`Položka #${index}: altCodes musí být pole.`);
    }
    if (item.altCodes.length > MAX_ALT_CODES) {
      throw new Error(`Položka #${index}: příliš mnoho altCodes.`);
    }
    out.altCodes = item.altCodes.map((code, i) =>
      sanitizeString(String(code), `altCodes[${i}]`),
    );
  }
  return out;
}

/**
 * Validuje a sanitizuje pole znaků ze rendereru / importu.
 * @param {unknown} data
 * @returns {object[]}
 */
function validateCharacters(data) {
  if (!Array.isArray(data)) {
    throw new Error('Data musí být pole znaků.');
  }
  if (data.length > MAX_CHARACTERS) {
    throw new Error(`Příliš mnoho znaků (max ${MAX_CHARACTERS}).`);
  }
  return data.map((item, index) => sanitizeCharacter(item, index));
}

module.exports = {
  validateCharacters,
  MAX_CHARACTERS,
  MAX_STRING,
};
