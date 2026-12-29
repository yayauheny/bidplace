import type { ComponentProps } from 'react';
import { expectTypeOf } from 'vitest';

import type {
  FigmaButton,
  FigmaButtonProps,
} from '../../src/components/figma/FigmaButton';
import type {
  ButtonProps,
  PrimaryButton,
  SecondaryButton,
  TextButton,
  TextButtonProps,
} from '../../src/components/ui/Button';

// Typechecked by the mobile tsconfig; no runtime rendering or Vitest execution needed.
type Action = { label: string; onPress: () => void };
type Link = { label: string; href: '/profile' };
type Cases = {
  press: Action;
  link: Link;
  route: {
    label: string;
    href: { pathname: '/register'; params: { redirectTo: '/' } };
  };
  both: Action & Link;
  neither: { label: string };
  invalidHref: { label: string; href: number };
};
type AcceptedBy<Props> = {
  [Name in keyof Cases]: Cases[Name] extends Props ? Name : never;
}[keyof Cases];
type Allowed = 'press' | 'link' | 'route';

expectTypeOf<AcceptedBy<FigmaButtonProps>>().toEqualTypeOf<Allowed>();
expectTypeOf<AcceptedBy<ButtonProps>>().toEqualTypeOf<Allowed>();
expectTypeOf<AcceptedBy<TextButtonProps>>().toEqualTypeOf<Allowed>();
expectTypeOf<
  AcceptedBy<ComponentProps<typeof FigmaButton>>
>().toEqualTypeOf<Allowed>();
expectTypeOf<
  AcceptedBy<ComponentProps<typeof PrimaryButton>>
>().toEqualTypeOf<Allowed>();
expectTypeOf<
  AcceptedBy<ComponentProps<typeof SecondaryButton>>
>().toEqualTypeOf<Allowed>();
expectTypeOf<
  AcceptedBy<ComponentProps<typeof TextButton>>
>().toEqualTypeOf<Allowed>();
