import React, { useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Shield, CreditCard, Check, ArrowLeft, Lock, Phone } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { PayPalScriptProvider, PayPalButtons } from '@paypal/react-paypal-js';
import { loadStripe } from '@stripe/stripe-js';
import ParticleField from '../components/fx/ParticleField';
import CursorGlow from '../components/fx/CursorGlow';

interface Plan {
  name: string;
  price: string;
  billingPeriod: 'monthly' | 'annual';
}

const stripePromise = loadStripe(import.meta.env.VITE_STRIPE_PUBLIC_KEY);

const Checkout = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLanguage();
  const [selectedMethod, setSelectedMethod] = useState<'stripe' | 'paypal'>('stripe');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState('');

  const plan = location.state?.plan || {
    name: 'Professional',
    price: '$99',
    billingPeriod: 'monthly'
  };

  // Get plan features based on selected plan
  const getPlanFeatures = () => {
    switch (plan.name) {
      case t('starter'):
        return [
          t('starterFeature1'),
          t('starterFeature2'),
          t('starterFeature3'),
          t('starterFeature4'),
          t('starterFeature5'),
          t('starterFeature6'),
        ];
      case t('professional'):
        return [
          t('professionalFeature1'),
          t('professionalFeature2'),
          t('professionalFeature3'),
          t('professionalFeature4'),
          t('professionalFeature5'),
          t('professionalFeature6'),
          t('professionalFeature7'),
        ];
      case t('enterprise'):
        return [
          t('enterpriseFeature1'),
          t('enterpriseFeature2'),
          t('enterpriseFeature3'),
          t('enterpriseFeature4'),
          t('enterpriseFeature5'),
          t('enterpriseFeature6'),
          t('enterpriseFeature7'),
          t('enterpriseFeature8'),
        ];
      default:
        return [];
    }
  };

  const handleStripePayment = async () => {
    try {
      setIsProcessing(true);
      setError('');

      const stripe = await stripePromise;
      if (!stripe) throw new Error('Stripe failed to load');

      // In a real application, this would call your backend to create a checkout session
      const response = await fetch('/api/create-checkout-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          plan: plan.name,
          price: plan.price,
          billingPeriod: plan.billingPeriod
        }),
      });

      const session = await response.json();

      const result = await stripe.redirectToCheckout({
        sessionId: session.id,
      });

      if (result.error) {
        throw result.error;
      }
    } catch (err: any) {
      setError(err.message || 'Payment failed. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePayPalPayment = async () => {
    setSelectedMethod('paypal');
    setError('');
  };

  const paypalOptions = {
    "client-id": import.meta.env.VITE_PAYPAL_CLIENT_ID,
    currency: "USD",
    intent: "capture",
    "data-client-token": import.meta.env.VITE_PAYPAL_CLIENT_TOKEN,
  };

  return (
    <div className="min-h-screen aurora-bg text-slate-200 flex flex-col justify-center py-12 sm:px-6 lg:px-8 overflow-x-hidden">
      <div className="aurora-grid" aria-hidden="true" />
      <CursorGlow />
      <div className="fixed inset-0 z-0 pointer-events-none" aria-hidden="true">
        <ParticleField density={0.6} />
      </div>

      <div className="relative z-10 sm:mx-auto sm:w-full sm:max-w-md">
        <Link to="/" className="flex items-center justify-center hover:opacity-90 transition-opacity">
          <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-indigo-500/40">
            <Phone className="h-6 w-6 text-white" />
          </div>
        </Link>
        <h2 className="mt-6 text-center text-3xl font-extrabold text-white">
          Complete your purchase
        </h2>
        <p className="mt-2 text-center text-sm text-slate-400">
          You're signing up for the{' '}
          <span className="font-medium text-gradient">{plan.name}</span> plan
        </p>
      </div>

      <div className="relative z-10 mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="glass-card py-8 px-4 sm:px-10">
          {/* Order Summary */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6 mb-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-medium text-white">Order Summary</h3>
              <span className="text-2xl font-bold text-white">{plan.price}</span>
            </div>
            <p className="text-sm text-slate-400 mb-4">
              Billed {plan.billingPeriod === 'monthly' ? 'monthly' : 'annually'}
            </p>
            <div className="border-t border-white/10 pt-4">
              <h4 className="text-sm font-medium text-slate-300 mb-3">Included features:</h4>
              <ul className="space-y-2.5">
                {getPlanFeatures().map((feature, index) => (
                  <li key={index} className="flex items-start text-sm text-slate-400">
                    <Check className="h-5 w-5 text-emerald-400 mr-2 flex-shrink-0" />
                    {feature}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {error && (
            <div className="mb-6 bg-red-500/10 border border-red-400/40 text-red-300 px-4 py-3 rounded-xl relative">
              {error}
            </div>
          )}

          {/* Payment Method Selection */}
          <div className="space-y-4">
            {/* Stripe */}
            <button
              onClick={() => setSelectedMethod('stripe')}
              className={`w-full flex items-center justify-between p-4 rounded-xl border-2 transition-all ${
                selectedMethod === 'stripe'
                  ? 'border-indigo-400/60 bg-indigo-500/10 shadow-lg shadow-indigo-500/20'
                  : 'border-white/10 bg-white/[0.03] hover:border-white/25'
              }`}
            >
              <div className="flex items-center">
                <CreditCard className={`h-6 w-6 ${
                  selectedMethod === 'stripe' ? 'text-indigo-300' : 'text-slate-500'
                }`} />
                <span className="ml-3 font-medium text-white">Credit or Debit Card</span>
              </div>
              <div className="flex items-center space-x-2">
                <img src="/visa.svg" alt="Visa" className="h-6" />
                <img src="/mastercard.svg" alt="Mastercard" className="h-6" />
                <img src="/amex.svg" alt="American Express" className="h-6" />
              </div>
            </button>

            {/* PayPal */}
            <button
              onClick={handlePayPalPayment}
              className={`w-full flex items-center justify-between p-4 rounded-xl border-2 transition-all ${
                selectedMethod === 'paypal'
                  ? 'border-indigo-400/60 bg-indigo-500/10 shadow-lg shadow-indigo-500/20'
                  : 'border-white/10 bg-white/[0.03] hover:border-white/25'
              }`}
            >
              <div className="flex items-center">
                <img src="/paypal.svg" alt="PayPal" className="h-6" />
                <span className="ml-3 font-medium text-white">PayPal</span>
              </div>
            </button>
          </div>

          {/* Payment Button */}
          {selectedMethod === 'stripe' ? (
            <button
              onClick={handleStripePayment}
              disabled={isProcessing}
              className={`mt-6 w-full flex items-center justify-center px-4 py-3 border border-transparent rounded-xl text-sm font-semibold text-white transition-all ${
                isProcessing
                  ? 'bg-white/10 cursor-not-allowed'
                  : 'bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 shadow-lg shadow-indigo-500/40 hover:shadow-indigo-500/60 hover:scale-[1.02]'
              }`}
            >
              <Lock className="h-5 w-5 mr-2" />
              {isProcessing ? 'Processing...' : 'Pay with Card'}
            </button>
          ) : (
            <div className="mt-6">
              <PayPalScriptProvider options={paypalOptions}>
                <PayPalButtons
                  style={{
                    layout: "horizontal",
                    color: "blue",
                    shape: "rect",
                    label: "pay"
                  }}
                  createOrder={(data, actions) => {
                    return actions.order.create({
                      purchase_units: [{
                        amount: {
                          value: plan.price.replace('$', ''),
                          currency_code: 'USD',
                        },
                      }],
                    });
                  }}
                  onApprove={async (data, actions) => {
                    if (actions.order) {
                      const details = await actions.order.capture();
                      // Handle successful payment
                      navigate('/register', {
                        state: {
                          plan: plan.name,
                          paymentDetails: details
                        }
                      });
                    }
                  }}
                />
              </PayPalScriptProvider>
            </div>
          )}

          {/* Back to Pricing */}
          <div className="mt-6">
            <Link
              to="/pricing"
              className="flex items-center justify-center text-sm text-indigo-300 hover:text-indigo-200 transition-colors"
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back to pricing
            </Link>
          </div>

          {/* Security Badges */}
          <div className="mt-8 pt-6 border-t border-white/10">
            <div className="flex items-center justify-center space-x-6 text-slate-400">
              <div className="flex items-center">
                <Lock className="h-5 w-5 mr-2 text-emerald-400" />
                <span className="text-sm">Secure checkout</span>
              </div>
              <div className="flex items-center">
                <Shield className="h-5 w-5 mr-2 text-emerald-400" />
                <span className="text-sm">SSL encrypted</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Checkout;
