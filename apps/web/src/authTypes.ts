export type AuthUser = {
  id: string;
  fullName: string;
  email: string;
  role: 'TRADER' | 'ADMIN';
  createdAt: string;
  isActive?: boolean;
};

export type AuthSession = {
  accessToken: string;
  user: AuthUser;
};
