'use strict';
exports.readTransactions = async (...args) => {
  const { readTransactions } = await import('../src/services/ai-stream.js');
  return readTransactions(...args);
};
