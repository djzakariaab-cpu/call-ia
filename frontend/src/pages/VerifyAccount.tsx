import React, { useEffect, useState } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { ShieldCheck, Mail, Smartphone, AlertCircle, CheckCircle2, LogOut } from 'lucide-react';
import { useUser } from '../contexts/UserContext';
import { api } from '../lib/api';

const CODE_LENGTH = 6;

/** Shared 6-digit code field. */
const CodeInput = ({
  value,
  onChange,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
}) => (
  <input
    type="text"
    inputMode="numeric"
    autoComplete="one-time-code"
    pattern="\d*"
    autoFocus={autoFocus}
    maxLength={CODE_LENGTH}
    value={value}
    onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
    placeholder="••••••"
    className="block w-full text-center text-2xl tracking-[0.4em] font-semibold py-2.5 input-glass"
  />
);

const VerifyAccount = () => {
  const navigate = useNavigate();
  const { user, loading, refreshUser, logout } = useUser();

  // Email step state
  const [emailCode, setEmailCode] = useState('');
  const [emailErr, setEmailErr] = useState('');
  const [emailInfo, setEmailInfo] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailCooldown, setEmailCooldown] = useState(0);

  // Phone step state
  const [phoneInput, setPhoneInput] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [phoneErr, setPhoneErr] = useState('');
  const [phoneInfo, setPhoneInfo] = useState('');
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [phoneCooldown, setPhoneCooldown] = useState(0);
  // The code is texted automatically once the email is confirmed.
  const [phoneSent, setPhoneSent] = useState(false);

  useEffect(() => {
    if (user?.phone) {
      setPhoneInput(user.phone);
      if (user.emailVerified) setPhoneSent(true);
    }
  }, [user?.phone, user?.emailVerified]);

  // Cooldown tickers.
  useEffect(() => {
    if (emailCooldown <= 0) return;
    const t = setTimeout(() => setEmailCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [emailCooldown]);
  useEffect(() => {
    if (phoneCooldown <= 0) return;
    const t = setTimeout(() => setPhoneCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [phoneCooldown]);

  // Once both are verified, head into the app.
  useEffect(() => {
    if (user && user.emailVerified && user.phoneVerified) navigate('/dashboard');
  }, [user, navigate]);

  if (loading) {
    return (
      <div className="min-h-screen aurora-bg flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-400" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (user.emailVerified && user.phoneVerified) return <Navigate to="/dashboard" replace />;

  const startCooldown = (msg: string, setCd: (n: number) => void) => {
    const m = /(\d+)\s*s/.exec(msg);
    setCd(m ? parseInt(m[1], 10) : 60);
  };

  // --- Email actions ---
  const verifyEmail = async (code: string) => {
    setEmailErr('');
    setEmailInfo('');
    setEmailBusy(true);
    try {
      const res = await api.verifyEmail(code);
      if (res?.sms_sent === true) {
        setPhoneInfo('We just texted your code.');
        setPhoneCooldown(60);
      } else if (res?.sms_sent === false) {
        setPhoneErr('We could not text your code. Check your number, then tap the button below.');
      }
      await refreshUser();
    } catch (err: any) {
      setEmailErr(err.message || 'Verification failed');
      setEmailCode('');
    } finally {
      setEmailBusy(false);
    }
  };
  const resendEmail = async () => {
    setEmailErr('');
    setEmailInfo('');
    try {
      await api.resendVerification();
      setEmailInfo('A fresh code is on its way — check your inbox (and spam).');
      setEmailCooldown(60);
    } catch (err: any) {
      setEmailErr(err.message || 'Could not resend the code');
      startCooldown(err?.message || '', setEmailCooldown);
    }
  };

  // --- Phone actions ---
  const sendPhone = async () => {
    setPhoneErr('');
    setPhoneInfo('');
    setPhoneBusy(true);
    try {
      const res = await api.sendPhoneCode(phoneInput || undefined);
      setPhoneSent(true);
      setPhoneInfo(`Code sent${res?.to ? ` to ${res.to}` : ''}.`);
      setPhoneCooldown(60);
      await refreshUser();
    } catch (err: any) {
      setPhoneErr(err.message || 'Could not send the SMS code');
      startCooldown(err?.message || '', setPhoneCooldown);
    } finally {
      setPhoneBusy(false);
    }
  };
  const verifyPhone = async (code: string) => {
    setPhoneErr('');
    setPhoneInfo('');
    setPhoneBusy(true);
    try {
      await api.verifyPhone(code);
      await refreshUser();
    } catch (err: any) {
      setPhoneErr(err.message || 'Verification failed');
      setPhoneCode('');
    } finally {
      setPhoneBusy(false);
    }
  };

  return (
    <div className="min-h-screen aurora-bg text-slate-200 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex justify-center">
          <ShieldCheck className="h-12 w-12 text-indigo-300" />
        </div>
        <h2 className="mt-6 text-center text-3xl font-extrabold text-white">
          Verify your account
        </h2>
        <p className="mt-2 text-center text-sm text-slate-400">
          Confirm your email first, then your phone number, to activate your account.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md space-y-5">
        {/* Email card */}
        <div className="glass-card py-6 px-4 sm:px-8">
          <div className="flex items-center mb-4">
            <Mail className="h-5 w-5 text-indigo-300 mr-2" />
            <h3 className="font-semibold text-white flex-1">Email</h3>
            {user.emailVerified && (
              <span className="inline-flex items-center text-emerald-300 text-sm">
                <CheckCircle2 className="h-5 w-5 mr-1" /> Verified
              </span>
            )}
          </div>

          {!user.emailVerified && (
            <>
              <p className="text-sm text-slate-400 mb-3">
                Enter the {CODE_LENGTH}-digit code we emailed to{' '}
                <span className="text-indigo-300">{user.email}</span>.
              </p>
              {emailErr && (
                <div className="mb-3 bg-red-500/10 border border-red-400/40 text-red-200 px-3 py-2 rounded-lg flex items-center text-sm">
                  <AlertCircle className="h-4 w-4 mr-2 flex-shrink-0" /> {emailErr}
                </div>
              )}
              {emailInfo && (
                <div className="mb-3 bg-emerald-500/10 border border-emerald-400/40 text-emerald-200 px-3 py-2 rounded-lg flex items-center text-sm">
                  <CheckCircle2 className="h-4 w-4 mr-2 flex-shrink-0" /> {emailInfo}
                </div>
              )}
              <CodeInput value={emailCode} onChange={setEmailCode} autoFocus />
              <button
                type="button"
                disabled={emailBusy || emailCode.length !== CODE_LENGTH}
                onClick={() => verifyEmail(emailCode)}
                className={`mt-3 w-full py-2 rounded-xl text-sm font-medium text-white ${
                  emailBusy || emailCode.length !== CODE_LENGTH
                    ? 'bg-white/10 cursor-not-allowed'
                    : 'bg-gradient-to-r from-indigo-500 to-violet-500 hover:from-indigo-400 hover:to-violet-400'
                }`}
              >
                {emailBusy ? 'Verifying…' : 'Verify email'}
              </button>
              <div className="mt-3 text-center text-sm text-slate-400">
                <button
                  type="button"
                  onClick={resendEmail}
                  disabled={emailCooldown > 0}
                  className={emailCooldown > 0 ? 'text-slate-500' : 'text-indigo-300 hover:text-indigo-200'}
                >
                  {emailCooldown > 0 ? `Resend in ${emailCooldown}s` : 'Resend email code'}
                </button>
              </div>
            </>
          )}
        </div>

        {/* Phone card */}
        <div className="glass-card py-6 px-4 sm:px-8">
          <div className="flex items-center mb-4">
            <Smartphone className="h-5 w-5 text-indigo-300 mr-2" />
            <h3 className="font-semibold text-white flex-1">Phone</h3>
            {user.phoneVerified && (
              <span className="inline-flex items-center text-emerald-300 text-sm">
                <CheckCircle2 className="h-5 w-5 mr-1" /> Verified
              </span>
            )}
          </div>

          {!user.phoneVerified && !user.emailVerified && (
            <p className="text-sm text-slate-400">
              Once your email is confirmed, we'll text a code to{' '}
              {user.phone ? <span className="text-indigo-300">{user.phone}</span> : 'your phone'}.
            </p>
          )}

          {!user.phoneVerified && user.emailVerified && (
            <>
              {phoneErr && (
                <div className="mb-3 bg-red-500/10 border border-red-400/40 text-red-200 px-3 py-2 rounded-lg flex items-center text-sm">
                  <AlertCircle className="h-4 w-4 mr-2 flex-shrink-0" /> {phoneErr}
                </div>
              )}
              {phoneInfo && (
                <div className="mb-3 bg-emerald-500/10 border border-emerald-400/40 text-emerald-200 px-3 py-2 rounded-lg flex items-center text-sm">
                  <CheckCircle2 className="h-4 w-4 mr-2 flex-shrink-0" /> {phoneInfo}
                </div>
              )}

              <label className="block text-sm text-slate-400 mb-1">Mobile number</label>
              <input
                type="tel"
                autoComplete="tel"
                placeholder="+1 202 555 0123"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                className="block w-full px-3 py-2 input-glass sm:text-sm"
              />
              <button
                type="button"
                disabled={phoneBusy || phoneCooldown > 0 || !phoneInput}
                onClick={sendPhone}
                className={`mt-2 w-full py-2 rounded-xl text-sm font-medium ${
                  phoneBusy || phoneCooldown > 0 || !phoneInput
                    ? 'bg-white/10 text-slate-400 cursor-not-allowed'
                    : 'bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/30'
                }`}
              >
                {phoneCooldown > 0
                  ? `Resend SMS in ${phoneCooldown}s`
                  : phoneSent
                  ? 'Resend SMS code'
                  : 'Send SMS code'}
              </button>

              {phoneSent && (
                <div className="mt-4">
                  <label className="block text-sm text-slate-400 mb-1">
                    Enter the {CODE_LENGTH}-digit code from the text
                  </label>
                  <CodeInput value={phoneCode} onChange={setPhoneCode} />
                  <button
                    type="button"
                    disabled={phoneBusy || phoneCode.length !== CODE_LENGTH}
                    onClick={() => verifyPhone(phoneCode)}
                    className={`mt-3 w-full py-2 rounded-xl text-sm font-medium text-white ${
                      phoneBusy || phoneCode.length !== CODE_LENGTH
                        ? 'bg-white/10 cursor-not-allowed'
                        : 'bg-gradient-to-r from-indigo-500 to-violet-500 hover:from-indigo-400 hover:to-violet-400'
                    }`}
                  >
                    {phoneBusy ? 'Verifying…' : 'Verify phone'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <div className="text-center">
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/login');
            }}
            className="inline-flex items-center text-sm text-slate-400 hover:text-slate-200"
          >
            <LogOut className="h-4 w-4 mr-1.5" />
            Sign out / use a different account
          </button>
        </div>
      </div>
    </div>
  );
};

export default VerifyAccount;
