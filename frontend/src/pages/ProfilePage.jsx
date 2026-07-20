import React, { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext'
import { usersApi } from '../api/users'
import Sidebar from '../components/Sidebar'
import { Navbar, PageHeader, Footer } from '../components/Layout'
import { Spinner } from '../components/UI'

/*
  ProfilePage — self-service "My Account" page, available to every
  authenticated role (USER, STAFF, ADMIN).

  Two independent forms, deliberately not combined into one:
    1. Profile Information (firstName, lastName, phone) — PATCH /users/me
    2. Change Password (currentPassword, newPassword, confirm) —
       POST /auth/change-password

  CHANGE in v2.0: this is the project's first dedicated "manage your own
  account" surface. Email is shown but NOT editable here — see
  ProfileDtos.UpdateProfileRequest's javadoc for why changing your own
  login identifier was deliberately scoped out (it touches JWT subject
  claims and would need its own verification flow to do safely).

  MENTOR NOTE — why password change updates session state but profile
  update doesn't touch the token: changing your password reissues your
  access/refresh tokens (the backend revokes every OTHER session at the
  same time — see AuthService.changePassword()), so the frontend must call
  updateSession() to swap in the new access token or the very next API call
  would 401. A name/phone change has nothing to do with credentials, so
  patchUser() just updates the locally cached display name — no token
  involved at all.
*/

const PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*\d).+$/

export default function ProfilePage() {
  const { user, patchUser, updateSession } = useAuth()

  // ── Profile info state ────────────────────────────────────────────────
  const [profile, setProfile] = useState(null)
  const [loadingProfile, setLoadingProfile] = useState(true)
  const [profileForm, setProfileForm] = useState({ firstName: '', lastName: '', phone: '' })
  const [profileErrors, setProfileErrors] = useState({})
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileFlash, setProfileFlash] = useState(null)

  // ── Password change state ────────────────────────────────────────────
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [pwErrors, setPwErrors] = useState({})
  const [changingPw, setChangingPw] = useState(false)
  const [pwFlash, setPwFlash] = useState(null)

  useEffect(() => {
    usersApi.getProfile()
      .then(data => {
        setProfile(data)
        setProfileForm({
          firstName: data.firstName ?? '',
          lastName: data.lastName ?? '',
          phone: data.phone ?? '',
        })
      })
      .catch(() => setProfileFlash({ type: 'error', text: 'Failed to load your profile.' }))
      .finally(() => setLoadingProfile(false))
  }, [])

  // ── Profile form handlers ──────────────────────────────────────────────

  const setProfileField = (field) => (e) =>
    setProfileForm(prev => ({ ...prev, [field]: e.target.value }))

  const validateProfile = () => {
    const e = {}
    if (!profileForm.firstName.trim() || profileForm.firstName.trim().length < 2)
      e.firstName = 'First name must be at least 2 characters.'
    if (!profileForm.lastName.trim() || profileForm.lastName.trim().length < 2)
      e.lastName = 'Last name must be at least 2 characters.'
    return e
  }

  const handleSaveProfile = async (e) => {
    e.preventDefault()
    const errs = validateProfile()
    if (Object.keys(errs).length > 0) {
      setProfileErrors(errs)
      return
    }
    setProfileErrors({})
    setSavingProfile(true)
    setProfileFlash(null)
    try {
      const updated = await usersApi.updateProfile({
        firstName: profileForm.firstName.trim(),
        lastName: profileForm.lastName.trim(),
        phone: profileForm.phone.trim() || null,
      })
      setProfile(updated)
      patchUser({ firstName: updated.firstName, lastName: updated.lastName })
      setProfileFlash({ type: 'success', text: 'Profile updated.' })
    } catch (err) {
      setProfileFlash({ type: 'error', text: err.response?.data?.message ?? 'Failed to update profile.' })
    } finally {
      setSavingProfile(false)
    }
  }

  // ── Password form handlers ─────────────────────────────────────────────

  const setPwField = (field) => (e) =>
    setPwForm(prev => ({ ...prev, [field]: e.target.value }))

  const validatePw = () => {
    const e = {}
    if (!pwForm.currentPassword)
      e.currentPassword = 'Enter your current password.'
    if (!pwForm.newPassword || pwForm.newPassword.length < 8)
      e.newPassword = 'New password must be at least 8 characters.'
    else if (!PASSWORD_PATTERN.test(pwForm.newPassword))
      e.newPassword = 'New password must contain at least one letter and one number.'
    if (pwForm.confirmPassword !== pwForm.newPassword)
      e.confirmPassword = 'Passwords do not match.'
    return e
  }

  const handleChangePassword = async (e) => {
    e.preventDefault()
    const errs = validatePw()
    if (Object.keys(errs).length > 0) {
      setPwErrors(errs)
      return
    }
    setPwErrors({})
    setChangingPw(true)
    setPwFlash(null)
    try {
      const data = await usersApi.changePassword({
        currentPassword: pwForm.currentPassword,
        newPassword: pwForm.newPassword,
      })
      updateSession(data) // fresh access token — this session keeps working, every other one is revoked
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' })
      setPwFlash({ type: 'success', text: 'Password changed. Other devices have been signed out.' })
    } catch (err) {
      setPwFlash({ type: 'error', text: err.response?.data?.message ?? 'Failed to change password.' })
    } finally {
      setChangingPw(false)
    }
  }

  return (
    <div className="shell">
      <Sidebar />
      <div className="shell-main">
        <Navbar title="My Account" />

        <div className="page-content page-content-narrow">
          <PageHeader
            title="My Account"
            subtitle="Update your profile information and change your password."
          />

          {loadingProfile ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem' }}>
              <Spinner size={28} />
            </div>
          ) : (
            <>
              {/* ── Profile Information ── */}
              <div className="form-card" style={{ marginBottom: '1.5rem' }}>
                <h3 className="detail-card-title" style={{ marginBottom: '1rem' }}>Profile Information</h3>

                {profileFlash && (
                  <div className={`alert alert-${profileFlash.type}`} style={{ marginBottom: '1rem' }}>
                    {profileFlash.text}
                  </div>
                )}

                <form onSubmit={handleSaveProfile} noValidate>
                  <div className="field-row">
                    <div className="field field-half">
                      <label className="field-label" htmlFor="firstName">First name</label>
                      <input
                        id="firstName"
                        type="text"
                        className={'field-input' + (profileErrors.firstName ? ' field-input-error' : '')}
                        value={profileForm.firstName}
                        onChange={setProfileField('firstName')}
                        maxLength={50}
                      />
                      {profileErrors.firstName && <p className="field-error">{profileErrors.firstName}</p>}
                    </div>
                    <div className="field field-half">
                      <label className="field-label" htmlFor="lastName">Last name</label>
                      <input
                        id="lastName"
                        type="text"
                        className={'field-input' + (profileErrors.lastName ? ' field-input-error' : '')}
                        value={profileForm.lastName}
                        onChange={setProfileField('lastName')}
                        maxLength={50}
                      />
                      {profileErrors.lastName && <p className="field-error">{profileErrors.lastName}</p>}
                    </div>
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="email">Email</label>
                    <input
                      id="email"
                      type="email"
                      className="field-input"
                      value={profile?.email ?? ''}
                      disabled
                      title="Email cannot be changed from this page"
                    />
                    <p className="field-hint">Your email is your login ID and can't be changed here.</p>
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="phone">
                      Phone <span className="field-optional">(optional)</span>
                    </label>
                    <input
                      id="phone"
                      type="tel"
                      className="field-input"
                      placeholder="e.g. 9876543210"
                      value={profileForm.phone}
                      onChange={setProfileField('phone')}
                      maxLength={20}
                    />
                  </div>

                  <div className="form-actions">
                    <button type="submit" className="btn btn-primary" disabled={savingProfile}>
                      {savingProfile ? 'Saving…' : 'Save Profile'}
                    </button>
                  </div>
                </form>
              </div>

              {/* ── Change Password ── */}
              <div className="form-card">
                <h3 className="detail-card-title" style={{ marginBottom: '1rem' }}>Change Password</h3>

                {pwFlash && (
                  <div className={`alert alert-${pwFlash.type}`} style={{ marginBottom: '1rem' }}>
                    {pwFlash.text}
                  </div>
                )}

                <form onSubmit={handleChangePassword} noValidate>
                  <div className="field">
                    <label className="field-label" htmlFor="currentPassword">Current password</label>
                    <input
                      id="currentPassword"
                      type="password"
                      className={'field-input' + (pwErrors.currentPassword ? ' field-input-error' : '')}
                      value={pwForm.currentPassword}
                      onChange={setPwField('currentPassword')}
                      autoComplete="current-password"
                    />
                    {pwErrors.currentPassword && <p className="field-error">{pwErrors.currentPassword}</p>}
                  </div>

                  <div className="field-row">
                    <div className="field field-half">
                      <label className="field-label" htmlFor="newPassword">New password</label>
                      <input
                        id="newPassword"
                        type="password"
                        className={'field-input' + (pwErrors.newPassword ? ' field-input-error' : '')}
                        value={pwForm.newPassword}
                        onChange={setPwField('newPassword')}
                        autoComplete="new-password"
                      />
                      {pwErrors.newPassword && <p className="field-error">{pwErrors.newPassword}</p>}
                    </div>
                    <div className="field field-half">
                      <label className="field-label" htmlFor="confirmPassword">Confirm new password</label>
                      <input
                        id="confirmPassword"
                        type="password"
                        className={'field-input' + (pwErrors.confirmPassword ? ' field-input-error' : '')}
                        value={pwForm.confirmPassword}
                        onChange={setPwField('confirmPassword')}
                        autoComplete="new-password"
                      />
                      {pwErrors.confirmPassword && <p className="field-error">{pwErrors.confirmPassword}</p>}
                    </div>
                  </div>

                  <p className="field-hint" style={{ marginBottom: '1rem' }}>
                    Changing your password will sign you out on every other device.
                  </p>

                  <div className="form-actions">
                    <button type="submit" className="btn btn-primary" disabled={changingPw}>
                      {changingPw ? 'Changing…' : 'Change Password'}
                    </button>
                  </div>
                </form>
              </div>
            </>
          )}
        </div>

        <Footer />
      </div>
    </div>
  )
}
