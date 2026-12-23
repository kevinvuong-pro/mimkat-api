import type { RegionalRuleSetProfile } from '@/kinship/kinship.types';

export const REGIONAL_RULESETS: Record<
  'vi-north' | 'vi-south' | 'vi-central',
  RegionalRuleSetProfile
> = {
  'vi-south': {
    code: 'vi-south',
    region: 'Miền Nam',
    name: 'Phổ thông Nam Bộ',
    overrides: {
      MOTHER: {
        callSelf: 'con',
        callTarget: 'má',
        reverseCallSelf: 'má',
        relationLabel: 'má (mẹ)',
        reverseCallTarget: 'con',
        reverseRelationLabel: 'con',
      },
      FATHER: {
        callSelf: 'con',
        callTarget: 'ba',
        reverseCallSelf: 'ba',
        reverseCallTarget: 'con',
        relationLabel: 'ba (cha)',
        reverseRelationLabel: 'con',
      },
      PATERNAL_AUNT_SISTER: {
        callSelf: 'cháu',
        callTarget: 'cô',
        reverseCallSelf: 'cô',
        reverseCallTarget: 'cháu',
        reverseRelationLabel: 'cháu',
        relationLabel: 'cô ruột bên nội',
      },
    },
  },
  'vi-central': {
    code: 'vi-central',
    region: 'Miền Trung',
    name: 'Phổ thông Trung Bộ',
    overrides: {
      MOTHER: {
        callSelf: 'con',
        callTarget: 'mạ',
        reverseCallSelf: 'mạ',
        relationLabel: 'mẹ (mạ)',
        reverseCallTarget: 'con',
        reverseRelationLabel: 'con',
      },
      FATHER: {
        callSelf: 'con',
        callTarget: 'ba',
        reverseCallSelf: 'ba',
        reverseCallTarget: 'con',
        reverseRelationLabel: 'con',
        relationLabel: 'cha (ba/tía)',
      },
      PATERNAL_AUNT_SISTER: {
        callTarget: 'o',
        callSelf: 'cháu',
        reverseCallSelf: 'o',
        reverseCallTarget: 'cháu',
        reverseRelationLabel: 'cháu',
        relationLabel: 'o ruột bên nội',
      },
    },
  },
  'vi-north': {
    code: 'vi-north',
    region: 'Miền Bắc',
    name: 'Phổ thông Bắc Bộ',
    overrides: {
      MOTHER: {
        callSelf: 'con',
        callTarget: 'mẹ',
        relationLabel: 'mẹ',
        reverseCallSelf: 'mẹ',
        reverseCallTarget: 'con',
        reverseRelationLabel: 'con',
      },
      FATHER: {
        callSelf: 'con',
        callTarget: 'bố',
        reverseCallSelf: 'bố',
        reverseCallTarget: 'con',
        relationLabel: 'cha (bố)',
        reverseRelationLabel: 'con',
      },
      PATERNAL_AUNT_SISTER: {
        callSelf: 'cháu',
        callTarget: 'cô',
        reverseCallSelf: 'cô',
        reverseCallTarget: 'cháu',
        reverseRelationLabel: 'cháu',
        relationLabel: 'cô ruột bên nội',
      },
      PATERNAL_UNCLE_OLDER: {
        callSelf: 'cháu',
        callTarget: 'bác',
        reverseCallSelf: 'bác',
        reverseCallTarget: 'cháu',
        reverseRelationLabel: 'cháu',
        relationLabel: 'bác ruột bên nội',
      },
      PATERNAL_UNCLE_YOUNGER: {
        callSelf: 'cháu',
        callTarget: 'chú',
        reverseCallSelf: 'chú',
        reverseCallTarget: 'cháu',
        reverseRelationLabel: 'cháu',
        relationLabel: 'chú ruột bên nội',
      },
    },
  },
};
