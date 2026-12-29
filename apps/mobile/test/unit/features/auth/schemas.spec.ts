import { describe, expect, it } from 'vitest';

import { newAccountSlugSchema, registerRequestSchema } from '@bidplace/contracts';

import { registerSubmission } from '../../../../src/features/auth/auth-dismissal';
import { loginFormSchema, registerFormSchema, resetPasswordFormSchema } from '../../../../src/features/auth/schemas';
import {
  nicknameSuggestionGenerator,
} from '../../../../src/features/auth/unique-names-generator-adapter';

describe('login form validation', () => {
  it('uses Russian validation copy for an invalid email', () => {
    const result = loginFormSchema.safeParse({ email: 'invalid', password: 'secret' });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.flatten().fieldErrors.email).toEqual(['Введите корректный email']);
    }
  });

  it('requires a password with Russian validation copy', () => {
    const result = loginFormSchema.safeParse({ email: 'user@example.com', password: '' });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.flatten().fieldErrors.password).toEqual(['Введите пароль']);
    }
  });
});

describe('registration form validation', () => {
  it('generates and refreshes exactly three distinct valid neutral nicknames', () => {
    const initial = nicknameSuggestionGenerator.generate();
    const refreshed = nicknameSuggestionGenerator.generate(initial);

    for (const suggestions of [initial, refreshed]) {
      expect(suggestions).toHaveLength(3);
      expect(new Set(suggestions).size).toBe(3);
      expect(
        suggestions.every((suggestion) =>
          newAccountSlugSchema.safeParse(suggestion).success,
        ),
      ).toBe(true);
      expect(
        suggestions.every((suggestion) =>
          /^[a-z]+\d{3}$/.test(suggestion),
        ),
      ).toBe(true);
    }
    expect(refreshed.every((suggestion) => !initial.includes(suggestion))).toBe(
      true,
    );
  });

  it.each([2, 3, 20, 21])('uses the shared new-nickname limit for %i characters', (length) => {
    const values = {
      email: 'author@example.com',
      password: 'password123',
      confirmPassword: 'password123',
      slug: 'a'.repeat(length),
      agreementAccepted: true,
      privacyAcknowledged: true,
      dataConsentGiven: true,
      age18Confirmed: true,
    };
    const valid = length >= 3 && length <= 20;
    const result = registerFormSchema.safeParse(values);
    expect(result.success).toBe(valid);
    if (!result.success) {
      expect(result.error.flatten().fieldErrors.slug).toEqual(['Никнейм должен содержать от 3 до 20 символов']);
    }
  });

  it('sends only fields required for registration after email proof', () => {
    const registration = registerFormSchema.parse({
      email: 'author@example.com',
      password: 'password123',
      confirmPassword: 'password123',
      slug: 'author',
      agreementAccepted: true,
      privacyAcknowledged: true,
      dataConsentGiven: true,
      age18Confirmed: true,
    });
    const submission = registerSubmission(registration, {
      version: 'v1',
      documents: [
        { id: 'agreement', version: 'v1', title: 'Agreement', markdown: 'Text' },
        { id: 'privacy', version: 'v1', title: 'Privacy', markdown: 'Text' },
        { id: 'data-consent', version: 'v1', title: 'Consent', markdown: 'Text' },
      ],
    });
    expect(submission).toEqual({
      email: 'author@example.com',
      password: 'password123',
      slug: 'author',
      legal: {
        agreement: { confirmed: true, version: 'v1' },
        privacy: { confirmed: true, version: 'v1' },
        dataConsent: { confirmed: true, version: 'v1' },
        age18Confirmed: true,
      },
    });
    expect(submission).not.toHaveProperty('confirmPassword');
    expect(submission).not.toHaveProperty('turnstileToken');
    expect(submission).not.toHaveProperty('phone');
    expect(registerRequestSchema.safeParse(submission).success).toBe(true);
  });

  it.each(['agreementAccepted', 'privacyAcknowledged', 'dataConsentGiven', 'age18Confirmed'] as const)(
    'requires independent confirmation %s',
    (field) => {
      const result = registerFormSchema.safeParse({
        email: 'author@example.com',
        password: 'password123',
        confirmPassword: 'password123',
        slug: 'author',
        agreementAccepted: true,
        privacyAcknowledged: true,
        dataConsentGiven: true,
        age18Confirmed: true,
        [field]: false,
      });
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error.flatten().fieldErrors[field]).toBeTruthy();
    },
  );

  it('keeps a repeated password in the form and out of the request', () => {
    const mismatch = registerFormSchema.safeParse({
      email: 'author@example.com',
      password: 'password123',
      confirmPassword: 'password1234',
      slug: 'author',
      agreementAccepted: true,
      privacyAcknowledged: true,
      dataConsentGiven: true,
      age18Confirmed: true,
    });
    expect(mismatch.success).toBe(false);
  });
});

describe('reset password form validation', () => {
  it('requires a password confirmation match', () => {
    const result = resetPasswordFormSchema.safeParse({
      password: 'password123',
      confirmPassword: 'different',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.flatten().fieldErrors.confirmPassword).toEqual([
        'Пароли не совпадают',
      ]);
    }
  });
});
