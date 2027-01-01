import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidEmailAddress,
  normalizeEmail,
  suggestEmailCorrection,
} from './emailValidation';

describe('normalizeEmail', () => {
  it('trims leading and trailing whitespace', () => {
    assert.equal(normalizeEmail('  runner@example.com  '), 'runner@example.com');
  });
});

describe('isValidEmailAddress', () => {
  it('accepts major provider addresses', () => {
    assert.equal(isValidEmailAddress('runner@gmail.com'), true);
    assert.equal(isValidEmailAddress('runner@yahoo.com'), true);
    assert.equal(isValidEmailAddress('runner@outlook.com'), true);
    assert.equal(isValidEmailAddress('runner@hotmail.com'), true);
    assert.equal(isValidEmailAddress('runner@icloud.com'), true);
  });

  it('accepts plus addressing, subdomains, and longer top-level domains', () => {
    assert.equal(isValidEmailAddress('runner+intervals@gmail.com'), true);
    assert.equal(isValidEmailAddress('coach@mail.club.example.com'), true);
    assert.equal(isValidEmailAddress('team@company.technology'), true);
    assert.equal(isValidEmailAddress('pat@studio.museum'), true);
  });

  it('accepts custom business domains', () => {
    assert.equal(isValidEmailAddress('hello@getsurmount.com'), true);
    assert.equal(isValidEmailAddress('training@northstar-running.co.uk'), true);
  });

  it('accepts uppercase domains and surrounding whitespace', () => {
    assert.equal(isValidEmailAddress('Runner@GMAIL.COM'), true);
    assert.equal(isValidEmailAddress('  runner@Example.COM  '), true);
  });

  it('rejects clearly malformed addresses', () => {
    assert.equal(isValidEmailAddress(''), false);
    assert.equal(isValidEmailAddress('not-an-email'), false);
    assert.equal(isValidEmailAddress('runner@'), false);
    assert.equal(isValidEmailAddress('@gmail.com'), false);
    assert.equal(isValidEmailAddress('runner@@gmail.com'), false);
    assert.equal(isValidEmailAddress('runner@gmail'), false);
    assert.equal(isValidEmailAddress('runner@.com'), false);
    assert.equal(isValidEmailAddress('runner@gmail.'), false);
    assert.equal(isValidEmailAddress('run ner@gmail.com'), false);
    assert.equal(isValidEmailAddress('.runner@gmail.com'), false);
    assert.equal(isValidEmailAddress('runner@gmail.c'), false);
  });
});

describe('suggestEmailCorrection', () => {
  it('corrects the requested Gmail domain typos', () => {
    assert.equal(suggestEmailCorrection('brandon@gmail.con'), 'brandon@gmail.com');
    assert.equal(suggestEmailCorrection('brandon@gmail.cmo'), 'brandon@gmail.com');
    assert.equal(suggestEmailCorrection('brandon@gmail.ocm'), 'brandon@gmail.com');
    assert.equal(suggestEmailCorrection('brandon@gmail.comm'), 'brandon@gmail.com');
    assert.equal(suggestEmailCorrection('brandon@gmail.coim'), 'brandon@gmail.com');
    assert.equal(suggestEmailCorrection('brandon@gamil.com'), 'brandon@gmail.com');
    assert.equal(suggestEmailCorrection('brandon@gmial.com'), 'brandon@gmail.com');
    assert.equal(suggestEmailCorrection('brandon@gmai.com'), 'brandon@gmail.com');
    assert.equal(suggestEmailCorrection('brandon@gmaill.com'), 'brandon@gmail.com');
    assert.equal(suggestEmailCorrection('brandon@gnail.com'), 'brandon@gmail.com');
  });

  it('corrects Yahoo, Hotmail, Outlook, and iCloud typos', () => {
    assert.equal(suggestEmailCorrection('runner@yahoo.con'), 'runner@yahoo.com');
    assert.equal(suggestEmailCorrection('runner@yaho.com'), 'runner@yahoo.com');
    assert.equal(suggestEmailCorrection('runner@yhaoo.com'), 'runner@yahoo.com');
    assert.equal(suggestEmailCorrection('runner@hotmail.con'), 'runner@hotmail.com');
    assert.equal(suggestEmailCorrection('runner@hotmial.com'), 'runner@hotmail.com');
    assert.equal(suggestEmailCorrection('runner@outlook.con'), 'runner@outlook.com');
    assert.equal(suggestEmailCorrection('runner@outlok.com'), 'runner@outlook.com');
    assert.equal(suggestEmailCorrection('runner@icloud.con'), 'runner@icloud.com');
    assert.equal(suggestEmailCorrection('runner@iclod.com'), 'runner@icloud.com');
  });

  it('matches domains case-insensitively and leaves the local part unchanged', () => {
    assert.equal(suggestEmailCorrection('Runner+Club@GMAIL.CON'), 'Runner+Club@gmail.com');
    assert.equal(suggestEmailCorrection('  Brandon@Gamil.Com  '), 'Brandon@gmail.com');
  });

  it('does not suggest corrections for valid provider or custom domains', () => {
    assert.equal(suggestEmailCorrection('runner@gmail.com'), null);
    assert.equal(suggestEmailCorrection('runner@yahoo.com'), null);
    assert.equal(suggestEmailCorrection('runner@outlook.com'), null);
    assert.equal(suggestEmailCorrection('runner@hotmail.com'), null);
    assert.equal(suggestEmailCorrection('runner@icloud.com'), null);
    assert.equal(suggestEmailCorrection('runner@googlemail.com'), null);
    assert.equal(suggestEmailCorrection('hello@getsurmount.com'), null);
    assert.equal(suggestEmailCorrection('coach@northstar.con'), null);
  });

  it('does not suggest corrections for incomplete addresses', () => {
    assert.equal(suggestEmailCorrection('brandon@'), null);
    assert.equal(suggestEmailCorrection('brandon@gmail'), null);
    assert.equal(suggestEmailCorrection('brandon@gmail.'), null);
    assert.equal(suggestEmailCorrection('gmail.con'), null);
    assert.equal(suggestEmailCorrection(''), null);
  });
});
