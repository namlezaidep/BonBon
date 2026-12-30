import {test} from 'node:test';
import assert from 'node:assert/strict';
import {carriesSecondFormat, detectEvidenceType, evidenceNameMatches, pdfIsPlain} from '../../apps/api/src/incidents/evidence-rules.ts';
import {committedDeposit, providerCanAddEvidence} from '../../apps/api/src/deposit-deductions/deduction-dispute-state.ts';

const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40, 7), Buffer.from('0000000049454e44ae426082', 'hex')]);
const pdf = (body = '', tail = 'startxref\n9\n%%EOF\n') => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n${body}\n${tail}`, 'latin1');

test('type comes from the leading bytes, not from any claim', () => {
  assert.equal(detectEvidenceType(png), 'png');
  assert.equal(detectEvidenceType(Buffer.from([255, 216, 255, 224])), 'jpeg');
  assert.equal(detectEvidenceType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1')), 'webp');
  assert.equal(detectEvidenceType(pdf()), 'pdf');
  for (const text of ['', 'MZ', '<html>', '<svg xmlns="x"/>', 'plain text', ' %PDF-1.4', 'GIF89a', 'PK\x03\x04']) assert.equal(detectEvidenceType(Buffer.from(text, 'latin1')), null, text);
});

test('file name must be a bare name whose extension fits the detected type', () => {
  for (const [name, type] of [['a.png', 'png'], ['ẢNH xe 1.PNG', 'png'], ['a.jpg', 'jpeg'], ['a.JPEG', 'jpeg'], ['a.webp', 'webp'], ['bao.gia.v1.2.pdf', 'pdf']]) {
    assert.equal(evidenceNameMatches(name, type), true, name);
  }
  for (const name of [undefined, '', '.png', 'png', 'a', 'a.jpg', 'a.png.exe', 'a.php.png', 'a.svg.png', '../a.png', '..\\a.png', '/etc/a.png', 'C:\\a.png', 'a\0.png', 'a\n.png', 'x'.repeat(260) + '.png']) {
    assert.equal(evidenceNameMatches(name, 'png'), false, String(name));
  }
});

test('files that carry a second format are refused', () => {
  assert.equal(carriesSecondFormat(png, 'png'), false);
  assert.equal(carriesSecondFormat(Buffer.concat([png, Buffer.from('tail')]), 'png'), true);
  const jpeg = (tail) => Buffer.concat([Buffer.from([255, 216, 255, 224]), Buffer.alloc(50, 1), Buffer.from(tail, 'latin1')]);
  assert.equal(carriesSecondFormat(jpeg('\xff\xd9'), 'jpeg'), false);
  for (const tail of ['<ScRiPt>1', '<!DOCTYPE  html>', '<?php 1', '<svg>', '%PDF-1.4', 'PK\x05\x06' + '\0'.repeat(18)]) assert.equal(carriesSecondFormat(jpeg(tail), 'jpeg'), true, tail);
  assert.equal(carriesSecondFormat(pdf('<script>'), 'pdf'), true);
});

test('PDF must be complete and free of visible active content', () => {
  assert.equal(pdfIsPlain(pdf()), true);
  for (const tail of ['', '%%EOF', 'startxref\n99999\n%%EOF']) assert.equal(pdfIsPlain(pdf('', tail)), false, tail);
  for (const name of ['/JavaScript', '/J#61vaScript', '/Open#41ction', '/Launch', '/EmbeddedFile', '/JS (x)', '/AA<<>>', '/SubmitForm']) assert.equal(pdfIsPlain(pdf(name)), false, name);
  // The same three letters inside compressed data are chance, not an action.
  assert.equal(pdfIsPlain(pdf('2 0 obj<</Length 9>>stream\nab/JS cd/AA \nendstream endobj')), true);
  // A stream cannot be used to hide the long names.
  assert.equal(pdfIsPlain(pdf('%stream\n/S/JavaScript\n%endstream')), false);
});

test('all deductions share one deposit and provider evidence stops at the decision', () => {
  const row = (status, proposedAmount, approvedAmount = null) => ({status, proposedAmount, approvedAmount});
  assert.equal(committedDeposit([]), 0n);
  assert.equal(committedDeposit([row('REJECTED', '9', '0'), row('DRAFT', '1'), row('PARTIALLY_APPROVED', '20', '5'), row('FINALIZED', '300', '100')]), 121n);
  assert.deepEqual(['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'DISPUTED', 'FINALIZED'].filter(providerCanAddEvidence),
    ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'DISPUTED']);
});
