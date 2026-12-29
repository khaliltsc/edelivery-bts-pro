'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { parseCsv, stringifyCsv, neutralizeFormula, parseMpdRows } = require('../../src/utils/csv');

describe('csv utils', () => {
  it('parses RFC 4180 CSV with quoted commas, escaped quotes, and BOM', () => {
    const input = '\uFEFFTracking ID,Associate Name,Driver ID,Seller Name,Amount\r\n' +
      'TRK001,"Sharma, Rahul",DA101,"Mega ""Pro"" Store",1250.50\n' +
      'TRK002,"Patel, Amit",DA102,"Simple Store",499\n';
    const rows = parseCsv(input);
    assert.equal(rows.length, 3);
    assert.equal(rows[1][1], 'Sharma, Rahul');
    assert.equal(rows[1][3], 'Mega "Pro" Store');
    assert.equal(rows[2][4], '499');
  });

  it('neutralizes CSV formula injection payloads', () => {
    assert.equal(neutralizeFormula('=CMD|"/C calc"!A0'), "'=CMD|\"/C calc\"!A0");
    assert.equal(neutralizeFormula('+1+2'), "'+1+2");
    assert.equal(neutralizeFormula('-500'), "'-500");
    assert.equal(neutralizeFormula('@SUM(A1:A2)'), "'@SUM(A1:A2)");
    assert.equal(neutralizeFormula('\tcmd'), "'\tcmd");
    assert.equal(neutralizeFormula('Safe Seller'), 'Safe Seller');
    assert.equal(neutralizeFormula(1234), '1234');
    const out = stringifyCsv(['Seller', 'Amount'], [['=EVIL()', 100]]);
    assert.match(out, /"'=EVIL\(\)"/);
  });

  it('maps MPD CSV rows with flexible column aliases', () => {
    const csv = 'AWB,Pickup Associate Name,Driver ID,Seller,Value (INR),Address\n' +
      'AWB-001,Rahul,DA01,Acme Shop,750,Ring Road\n' +
      ',Missing ID,DA02,Ghost,100,Nowhere\n';
    const mapped = parseMpdRows(csv);
    assert.equal(mapped.length, 1);
    assert.equal(mapped[0].trackingId, 'AWB-001');
    assert.equal(mapped[0].associateName, 'Rahul');
    assert.equal(mapped[0].associateId, 'DA01');
    assert.equal(mapped[0].amount, 750);
  });
});
