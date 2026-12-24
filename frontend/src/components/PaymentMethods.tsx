import React, { useState } from 'react';
import { PayPalScriptProvider, PayPalButtons } from '@paypal/react-paypal-js';
import { loadStripe } from '@stripe/stripe-js';
import { CreditCard, Shield, Lock, AlertCircle } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

interface PaymentMethodsProps {
  amount: number;
  currency: string;
  onSuccess: (details: any) => void;
  onError: (error: any) => void;
}

// Demo Stripe public key
const DEMO_STRIPE_KEY = 'pk_test_51O4QwqKV9N7PGCFtFc8hMeNuThTSIPwJPkFGAuVrTRphR1gBnBQnSqVFBApNxAMi9pZi5G1mZwEI9VNiUHYUEHQm00Ry4kHHkm';

const PaymentMethods: React.FC<PaymentMethodsProps> = ({
  amount,
  currency,
  onSuccess,
  onError,
}) => {
  const { t } = useLanguage();
  const [selectedMethod, setSelectedMethod] = useState<'stripe' | 'paypal'>('stripe');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState('');
  const [demoSuccess, setDemoSuccess] = useState(false);

  const handleStripePayment = async () => {
    try {
      setIsProcessing(true);
      setError('');
      
      // Simulate payment processing
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      // Demo success
      setDemoSuccess(true);
      onSuccess({ id: 'demo_payment_' + Date.now() });
      
    } catch (err: any) {
      setError('Demo payment failed. Please try again.');
      onError(err);
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePayPalPayment = async () => {
    setSelectedMethod('paypal');
    setError('');
  };

  // SVG components for payment logos
  const PayPalLogo = () => (
    <svg viewBox="0 0 101 32" className="h-6 w-auto">
      <path fill="#253B80" d="M12.237 2.8H4.437c-.559 0-1.034.405-1.122.95L.012 27.091c-.065.415.255.791.679.791h4.946c.559 0 1.034-.405 1.122-.95l.899-5.697c.087-.546.563-.95 1.122-.95h2.478c5.368 0 8.457-2.593 9.268-7.738.364-2.247 0-4.012-1.043-5.245C18.292 3.777 15.61 2.8 12.237 2.8zm.937 7.619c-.445 2.922-2.676 2.922-4.835 2.922h-1.229l.862-5.457c.052-.329.334-.572.671-.572h.563c1.47 0 2.858 0 3.574.837.429.502.559 1.243.394 2.27z"/>
      <path fill="#179BD7" d="M35.648 10.145h-4.946c-.337 0-.619.243-.671.572l-.171 1.087-.272-.394c-.843-1.224-2.723-1.634-4.594-1.634-4.301 0-7.97 3.257-8.691 7.828-.371 2.276.156 4.451 1.444 5.967 1.182 1.395 2.873 1.977 4.89 1.977 3.455 0 5.37-2.217 5.37-2.217l-.173 1.077c-.065.415.255.791.679.791h4.455c.559 0 1.034-.405 1.122-.95l2.114-13.413c.065-.414-.255-.791-.679-.791h.123zm-6.907 7.619c-.376 2.226-2.146 3.718-4.406 3.718-1.132 0-2.037-.364-2.62-1.052-.578-.683-.797-1.657-.614-2.74.363-2.217 2.145-3.718 4.384-3.718 1.109 0 2.01.364 2.602 1.061.593.694.823 1.667.654 2.731z"/>
      <path fill="#253B80" d="M55.288 10.145h-4.955c-.474 0-.916.243-1.177.649l-6.79 9.997-.876-9.546c-.069-.546-.535-.95-1.094-.95h-4.869c-.467 0-.798.456-.694.902l2.532 14.875c.043.249.063.498.063.749 0 .8-.514 1.448-1.446 1.832-.932.383-1.889.574-2.87.574h-.78c-.474 0-.86.385-.86.859v3.887c0 .474.386.859.86.859h2.039c2.055 0 4.062-.43 5.795-1.649 1.732-1.219 2.896-2.996 3.488-5.327l8.724-15.162c.249-.432-.068-.949-.56-.949z"/>
      <path fill="#179BD7" d="M77.907 10.145h-4.946c-.337 0-.619.243-.671.572l-.171 1.087-.272-.394c-.843-1.224-2.723-1.634-4.594-1.634-4.301 0-7.97 3.257-8.691 7.828-.371 2.276.156 4.451 1.444 5.967 1.182 1.395 2.873 1.977 4.89 1.977 3.455 0 5.37-2.217 5.37-2.217l-.173 1.077c-.065.415.255.791.679.791h4.455c.559 0 1.034-.405 1.122-.95l2.114-13.413c.065-.414-.255-.791-.679-.791h.123zM71 17.764c-.376 2.226-2.146 3.718-4.406 3.718-1.132 0-2.037-.364-2.62-1.052-.578-.683-.797-1.657-.614-2.74.363-2.217 2.145-3.718 4.384-3.718 1.109 0 2.01.364 2.602 1.061.593.694.823 1.667.654 2.731z"/>
      <path fill="#253B80" d="M86.66 3.414l-3.702 23.677c-.065.415.255.791.679.791h4.36c.559 0 1.034-.405 1.122-.95l3.654-23.143c.065-.415-.255-.791-.679-.791h-4.755c-.337 0-.619.243-.671.572l-.008-.156z"/>
    </svg>
  );

  const VisaLogo = () => (
    <svg viewBox="0 0 1000 324" className="h-6 w-auto">
      <path fill="#1434CB" d="M651.185 7.513h-98.643c-17.134 0-31.879 12.379-34.664 29.278L447.099 310.59c-2.013 12.131 7.407 23.115 19.791 23.115h51.432c17.134 0 31.879-12.379 34.664-29.278l14.531-91.805c2.785-16.899 17.53-29.278 34.664-29.278h62.271c83.686 0 131.999-40.534 144.63-120.862 5.708-35.187.226-62.825-16.291-82.133C775.553 -37.098 720.704 7.513 651.185 7.513zM669.837 118.4l-9.209 58.107c-1.505 9.509-9.734 16.234-19.396 16.234h-29.807c-9.662 0-16.133-9.509-12.871-18.764l9.209-58.107c1.505-9.509 9.734-16.234 19.396-16.234h29.807c9.662 0 16.133 9.509 12.871 18.764z"/>
      <path fill="#1434CB" d="M217.342 7.513H14.727C6.595 7.513 0 14.108 0 22.24v288.218c0 8.132 6.595 14.727 14.727 14.727h202.615c8.132 0 14.727-6.595 14.727-14.727V22.24c0-8.132-6.595-14.727-14.727-14.727z"/>
      <path fill="#1434CB" d="M449.731 7.513h-98.643c-17.134 0-31.879 12.379-34.664 29.278l-70.779 273.799c-2.013 12.131 7.407 23.115 19.791 23.115h51.432c17.134 0 31.879-12.379 34.664-29.278l14.531-91.805c2.785-16.899 17.53-29.278 34.664-29.278h62.271c83.686 0 131.999-40.534 144.63-120.862 5.708-35.187.226-62.825-16.291-82.133C574.099-37.098 519.25 7.513 449.731 7.513zM468.383 118.4l-9.209 58.107c-1.505 9.509-9.734 16.234-19.396 16.234h-29.807c-9.662 0-16.133-9.509-12.871-18.764l9.209-58.107c1.505-9.509 9.734-16.234 19.396-16.234h29.807c9.662 0 16.133 9.509 12.871 18.764z"/>
      <path fill="#1434CB" d="M852.619 7.513h-98.643c-17.134 0-31.879 12.379-34.664 29.278l-70.779 273.799c-2.013 12.131 7.407 23.115 19.791 23.115h51.432c17.134 0 31.879-12.379 34.664-29.278l14.531-91.805c2.785-16.899 17.53-29.278 34.664-29.278h62.271c83.686 0 131.999-40.534 144.63-120.862 5.708-35.187.226-62.825-16.291-82.133C976.987-37.098 922.138 7.513 852.619 7.513zM871.271 118.4l-9.209 58.107c-1.505 9.509-9.734 16.234-19.396 16.234h-29.807c-9.662 0-16.133-9.509-12.871-18.764l9.209-58.107c1.505-9.509 9.734-16.234 19.396-16.234h29.807c9.662 0 16.133 9.509 12.871 18.764z"/>
    </svg>
  );

  const MasterCardLogo = () => (
    <svg viewBox="0 0 131.39 86.9" className="h-6 w-auto">
      <path fill="#FF5F00" d="M48.37 15.14h34.66v56.61H48.37z"/>
      <path fill="#EB001B" d="M51.94 43.45c0-11.52 5.39-21.77 13.75-28.31C58.96 8.94 50.13 5.33 40.41 5.33 18.09 5.33 0 23.42 0 45.74c0 22.32 18.09 40.41 40.41 40.41 9.72 0 18.55-3.61 25.28-9.81-8.36-6.54-13.75-16.79-13.75-28.31"/>
      <path fill="#F79E1B" d="M131.39 45.74c0 22.32-18.09 40.41-40.41 40.41-9.72 0-18.55-3.61-25.28-9.81 8.36-6.54 13.75-16.79 13.75-28.31 0-11.52-5.39-21.77-13.75-28.31C72.43 8.94 81.26 5.33 90.98 5.33c22.32 0 40.41 18.09 40.41 40.41"/>
    </svg>
  );

  const AmexLogo = () => (
    <svg viewBox="0 0 104 64" className="h-6 w-auto">
      <path fill="#2E77BC" d="M104 50.27V58a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6v-7.73c2.16-.77 4.09-2.46 5.01-4.77l14.36-35.9A6 6 0 0 1 25.13 6h53.74a6 6 0 0 1 5.76 4.3l14.36 35.9c.92 2.31 2.85 4 5.01 4.77z"/>
      <path fill="#FFF" d="M20.52 44h-8.54l-1.95-4.96h-10.6L-2.52 44h-8.18l11.89-27.65h7.89L20.52 44zm-12.52-11.2l-3.47-9.16-3.47 9.16h6.94zm24.9 11.2h-7.85V16.35h7.85V44zm23.06 0h-6.9l-9.24-15.26V44h-7.85V16.35h7.2l8.94 14.77V16.35h7.85V44zm23.06 0h-8.54l-1.95-4.96h-10.6L54.98 44H46.8l11.89-27.65h7.89L78.02 44zm-12.52-11.2l-3.47-9.16-3.47 9.16h6.94z"/>
    </svg>
  );

  if (demoSuccess) {
    return (
      <div className="bg-green-50 p-6 rounded-lg text-center">
        <div className="flex justify-center mb-4">
          <div className="h-12 w-12 rounded-full bg-green-100 flex items-center justify-center">
            <Shield className="h-6 w-6 text-green-600" />
          </div>
        </div>
        <h3 className="text-lg font-medium text-green-900 mb-2">Payment Successful!</h3>
        <p className="text-green-700">Your demo payment has been processed successfully.</p>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto bg-white rounded-xl shadow-lg overflow-hidden">
      <div className="p-6 space-y-6">
        <div className="flex justify-between items-center">
          <h3 className="text-lg font-semibold text-gray-900">{t('selectPaymentMethod')}</h3>
          <div className="flex items-center text-sm text-gray-500">
            <Lock className="h-4 w-4 mr-1" />
            Demo Mode
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-start">
            <AlertCircle className="h-5 w-5 text-red-400 mt-0.5 mr-2" />
            <p className="text-sm text-red-600">{error}</p>
          </div>
        )}

        <div className="space-y-4">
          {/* Stripe */}
          <button
            onClick={() => setSelectedMethod('stripe')}
            className={`w-full flex items-center justify-between p-4 rounded-lg border-2 transition-colors ${
              selectedMethod === 'stripe'
                ? 'border-indigo-600 bg-indigo-50'
                : 'border-gray-200 hover:border-indigo-200'
            }`}
          >
            <div className="flex items-center">
              <CreditCard className={`h-6 w-6 ${
                selectedMethod === 'stripe' ? 'text-indigo-600' : 'text-gray-400'
              }`} />
              <span className="ml-3 font-medium text-gray-900">Credit or Debit Card</span>
            </div>
            <div className="flex items-center space-x-4">
              <VisaLogo />
              <MasterCardLogo />
              <AmexLogo />
            </div>
          </button>

          {/* PayPal */}
          <button
            onClick={handlePayPalPayment}
            className={`w-full flex items-center justify-between p-4 rounded-lg border-2 transition-colors ${
              selectedMethod === 'paypal'
                ? 'border-indigo-600 bg-indigo-50'
                : 'border-gray-200 hover:border-indigo-200'
            }`}
          >
            <div className="flex items-center">
              <PayPalLogo />
            </div>
          </button>
        </div>

        {/* Selected Payment Method Content */}
        <div className="mt-6">
          {selectedMethod === 'stripe' ? (
            <button
              onClick={handleStripePayment}
              disabled={isProcessing}
              className={`w-full flex items-center justify-center px-4 py-3 border border-transparent rounded-lg text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 ${
                isProcessing ? 'opacity-75 cursor-not-allowed' : ''
              }`}
            >
              <Lock className="h-5 w-5 mr-2" />
              {isProcessing ? 'Processing Demo Payment...' : 'Pay with Card (Demo)'}
            </button>
          ) : (
            <div className="rounded-lg border border-gray-200 p-4">
              <PayPalScriptProvider options={{
                "client-id": "demo_paypal_client_id",
                currency: currency,
              }}>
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
                          value: amount.toString(),
                          currency_code: currency,
                        },
                      }],
                    });
                  }}
                  onApprove={async (data, actions) => {
                    setDemoSuccess(true);
                    onSuccess({ id: 'demo_paypal_' + Date.now() });
                  }}
                />
              </PayPalScriptProvider>
            </div>
          )}
        </div>

        {/* Security Badges */}
        <div className="mt-6 pt-6 border-t border-gray-200">
          <div className="flex items-center justify-center space-x-6 text-gray-500">
            <div className="flex items-center">
              <Lock className="h-5 w-5 mr-2" />
              <span className="text-sm">Demo Mode - No Real Payments</span>
            </div>
            <div className="flex items-center">
              <Shield className="h-5 w-5 mr-2" />
              <span className="text-sm">Test Environment</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PaymentMethods;