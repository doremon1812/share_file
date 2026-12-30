import crypto from 'node:crypto';

const ANIMALS = [
  'Cáo',
  'Mèo',
  'Hổ',
  'Sóc',
  'Chim Én',
  'Gấu Trúc',
  'Cá Heo',
  'Thỏ',
  'Hạc',
  'Rùa',
  'Sư Tử',
  'Đại Bàng',
  'Sói',
  'Hươu',
  'Báo',
  'Cú Mèo',
  'Ong',
  'Rồng',
  'Voi',
  'Hải Âu',
  'Công',
  'Cánh Cụt',
  'Rái Cá',
  'Kỳ Lân',
];

const ADJECTIVES = [
  'Xanh',
  'Bạc',
  'Vàng',
  'Nâu',
  'Trắng',
  'Đỏ',
  'Tím',
  'Cam',
  'Ngọc',
  'Lam',
  'Hồng',
  'Biển',
  'Mây',
  'Nắng',
  'Gió',
  'Sao',
];

export function generateId() {
  return crypto.randomUUID();
}

export function generateName() {
  const animal = ANIMALS[crypto.randomInt(ANIMALS.length)];
  const adj = ADJECTIVES[crypto.randomInt(ADJECTIVES.length)];
  return `${animal} ${adj}`;
}
