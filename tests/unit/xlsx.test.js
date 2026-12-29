'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buildXlsx, readXlsx } = require('../../src/utils/xlsx');

describe('xlsx pure-node OOXML utils', () => {
  it('round-trips multi-sheet XLSX files with formula injection neutralization', () => {
    const sheets = [
      {
        name: 'All_Shipments',
        headers: ['Tracking ID', 'Seller Name', 'Value (INR)', 'Status'],
        rows: [
          ['TRK1001', 'Alpha & Sons <Ltd>', 1250.5, 'Pending'],
          ['TRK1002', '=SUM(1,2)', 400, 'BTS Done']
        ]
      },
      {
        name: 'Pending_Associates',
        headers: ['Associate', 'Count'],
        rows: [['Rahul', 1]]
      }
    ];
    const buf = buildXlsx(sheets);
    assert.ok(Buffer.isBuffer(buf));
    assert.equal(buf[0], 0x50); // 'P'
    assert.equal(buf[1], 0x4b); // 'K'

    const parsed = readXlsx(buf);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].name, 'All_Shipments');
    assert.deepEqual(parsed[0].rows[0], ['Tracking ID', 'Seller Name', 'Value (INR)', 'Status']);
    assert.equal(parsed[0].rows[1][0], 'TRK1001');
    assert.equal(parsed[0].rows[1][1], 'Alpha & Sons <Ltd>');
    assert.equal(parsed[0].rows[1][2], '1250.5');
    // Formula string must be neutralized with leading apostrophe
    assert.equal(parsed[0].rows[2][1], "'=SUM(1,2)");
    assert.equal(parsed[1].rows[1][0], 'Rahul');
  });
});
