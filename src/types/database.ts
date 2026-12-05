export type MemberRole = 'owner' | 'member';

export type Family = {
  id: string;
  name: string;
  invite_code: string;
  created_at: string;
};

export type Member = {
  id: string;
  family_id: string;
  user_id: string;
  role: MemberRole;
  joined_at: string;
  email?: string | null;
};

export type GroceryList = {
  id: string;
  family_id: string;
  name: string;
  created_by: string;
  created_at: string;
};

export type GroceryItem = {
  id: string;
  list_id: string;
  name: string;
  quantity: number;
  note: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  claimed_by: string | null;
  claimed_at: string | null;
  purchased: boolean;
  purchased_by: string | null;
  purchased_at: string | null;
};

export type GroceryItemInput = {
  name: string;
  quantity: number;
  note: string | null;
};

export type Store = {
  id: string;
  family_id: string;
  name: string;
  created_by: string;
  created_at: string;
};

export type PriceRow = {
  id: string;
  item_id: string;
  store_id: string;
  price: number;
  unit_label: string;
  recorded_by: string;
  recorded_at: string;
};

export type PriceRowInput = {
  item_id: string;
  store_id: string;
  price: number;
  unit_label: string;
};
