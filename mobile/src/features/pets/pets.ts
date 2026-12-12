export type Pet = {
  id: number; name: string; species: 'cat'; breed: string | null;
  sex: 'male' | 'female' | 'unknown'; birth_date: string | null; neutered: boolean;
  body_type?: 'slim' | 'standard' | 'chubby';
};

export type PetDraft = {
  name: string; breed: string; sex: Pet['sex']; birth_date: string;
  neutered: boolean; body_type: NonNullable<Pet['body_type']>;
};

export const emptyDraft: PetDraft = { name: '', breed: '', sex: 'unknown', birth_date: '', neutered: false, body_type: 'standard' };

export function draftFromPet(pet: Pet): PetDraft {
  return { name: pet.name, breed: pet.breed ?? '', sex: pet.sex, birth_date: pet.birth_date ?? '', neutered: pet.neutered, body_type: pet.body_type ?? 'standard' };
}

export function petMeta(pet: Pet): string {
  const parts: string[] = [pet.breed ?? '猫咪'];
  if (pet.birth_date) {
    const birth = new Date(pet.birth_date);
    const months = Math.max(0, Math.floor((Date.now() - birth.getTime()) / (30.44 * 24 * 3600 * 1000)));
    parts.push(months < 12 ? `${months} 个月` : `${Math.floor(months / 12)} 岁`);
  }
  parts.push(pet.neutered ? '已绝育' : '未绝育');
  return parts.join(' · ');
}
