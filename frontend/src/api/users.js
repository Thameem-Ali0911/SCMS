import api from './axios'

/*
  users.js — "my account" self-service API calls.

  changePassword() lives here rather than in a separate auth.js because,
  from the frontend's point of view, it's still a "my account" action the
  Profile page triggers — but note its response shape is the SAME as
  login/register (a fresh {accessToken, ...} pair, since the backend
  reissues tokens on a password change). The Profile page passes that
  response straight to AuthContext's updateSession(), exactly like
  LoginPage does after a successful login.
*/

export const usersApi = {
  getProfile: () =>
    api.get('/users/me').then(r => r.data),

  updateProfile: (payload) =>
    api.patch('/users/me', payload).then(r => r.data),

  changePassword: (payload) =>
    api.post('/auth/change-password', payload).then(r => r.data),
}
