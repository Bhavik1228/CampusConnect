import test from 'node:test';
import assert from 'node:assert/strict';
import { generateTeacherLoginIdentifier } from '../supabase/functions/_shared/teacher-login.ts';

test('uses teacher prefix, normalized employee number, name, and configured domain', () => {
  assert.equal(
    generateTeacherLoginIdentifier('0042', 'André-Marie', 'Teachers.Example.Edu'),
    't0042andremarie@teachers.example.edu',
  );
});

test('requires a first name that can be normalized for a login', () => {
  assert.throws(
    () => generateTeacherLoginIdentifier('0042', '王', 'teachers.example.edu'),
    /first name must contain/i,
  );
});

test('requires a usable teacher employee number', () => {
  assert.throws(
    () => generateTeacherLoginIdentifier('---', 'Taylor', 'teachers.example.edu'),
    /employee number is required/i,
  );
});
