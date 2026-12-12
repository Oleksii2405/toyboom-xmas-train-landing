const fs = require('fs');
const path = require('path');

const LOG_PATH = path.join(__dirname, '..', '..', 'data', 'orders.log.jsonl');

function appendOrderLog(order) {
  fs.appendFileSync(LOG_PATH, JSON.stringify(order) + '\n', 'utf8');
}

module.exports = { appendOrderLog };
