import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateStudentLoginIdentifier,
  generateTemporaryPassword,
  normalizeLoginName,
  normalizeStudentLoginDomain,
} from '../supabase/functions/_shared/student-login.ts';

test('normalizes accented and punctuated first names', () => {
  assert.equal(normalizeLoginName('  André-Marie  '), 'andremarie');
  assert.equal(normalizeLoginName('王 小明'), 'student');
});

test('generates a login identifier without changing the original student name', () => {
  assert.equal(
    generateStudentLoginIdentifier('002', 'Bhavik', 'students.example.edu'),
    's002bhavik@students.example.edu',
  );
});

test('validates and normalizes school login domains', () => {
  assert.equal(normalizeStudentLoginDomain('Students.Example.Edu'), 'students.example.edu');
  assert.throws(() => normalizeStudentLoginDomain('myschool'), /valid student login domain/i);
});

test('detects duplicate normalized identifiers', () => {
  const identifiers = new Set();
  const first = generateStudentLoginIdentifier('002', 'André', 'students.example.edu');
  const duplicate = generateStudentLoginIdentifier('002', 'Andre', 'students.example.edu');
  identifiers.add(first);
  assert.equal(identifiers.has(duplicate), true);
});

test('temporary passwords are strong and contain no newline or whitespace', () => {
  const password = generateTemporaryPassword();
  assert.equal(password.length, 24);
  assert.doesNotMatch(password, /\s/);
});
