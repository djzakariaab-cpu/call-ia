import React, { createContext, useContext, useState } from 'react';

type Language = 'en' | 'fr';

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: string) => string;
}

const translations = {
  en: {
    // App
    'appTitle': 'Call-AI',
    'supportAgent': 'Support Agent',
    'search': 'Search',
    'searchPlaceholder': 'Search...',
    'notifications': 'View notifications',
    
    // Navigation & Common
    'signIn': 'Sign In',
    'save': 'Save',
    'saving': 'Saving...',
    'delete': 'Delete',
    'edit': 'Edit',
    'confirm': 'Confirm',
    
    // Hero Section
    'heroTitle': 'Transform Your Call Center',
    'heroTitleHighlight': 'With AI-Powered Intelligence',
    'heroDesc': 'Revolutionize customer service with our AI-powered call center solution. Handle more calls, reduce wait times, and deliver exceptional experiences in multiple languages.',
    'getStartedButton': 'Get Started',
    'liveDemo': 'Watch Demo',
    
    // Features Section
    'enterpriseFeatures': 'Enterprise-Grade Features',
    'featuresSubtitle': 'Everything you need to run a modern call center',
    'feature1Title': 'AI-Powered Agents',
    'feature1Desc': 'Intelligent virtual agents that understand context and deliver natural conversations',
    'feature2Title': 'Multilingual Support',
    'feature2Desc': 'Seamless communication in multiple languages with real-time translation',
    'feature3Title': 'Enterprise Security',
    'feature3Desc': 'Bank-grade encryption and compliance with industry standards',
    'feature4Title': 'Advanced Analytics',
    'feature4Desc': 'Deep insights into call patterns, sentiment, and performance metrics',
    
    // Pricing
    'pricingTitle': 'Simple, Transparent Pricing',
    'pricingDesc': 'Choose the perfect plan for your business',
    'monthlyBilling': 'Monthly Billing',
    'annualBilling': 'Annual Billing',
    'save20': 'save 20%',
    'mo': 'mo',
    'yr': 'yr',
    'custom': 'Custom',
    'mostPopular': 'Most Popular',
    'completePayment': 'Complete Payment',
    
    // Plans
    'freeTrial': 'Free Trial',
    'freeTrialDesc': 'Try real AI calls on your own contacts',
    'starter': 'Starter',
    'starterDesc': 'For small teams starting to prospect',
    'professional': 'Professional',
    'professionalDesc': 'For teams calling at scale',
    'enterprise': 'Enterprise',
    'enterpriseDesc': 'For organizations with custom volume',
    'noCreditCard': 'No credit card required',

    // Plan Features
    'freeTrialFeature1': '5 minutes of AI calls',
    'freeTrialFeature2': 'Test calls to your own verified number',
    'freeTrialFeature3': 'Ready-made multilingual agents',
    'freeTrialFeature4': 'Call recordings & transcripts',
    'freeTrialFeature5': '14-day trial — single user',

    'starterFeature1': '1,500 call minutes / month',
    'starterFeature2': 'Call any phone number',
    'starterFeature3': 'Bulk calling campaigns',
    'starterFeature4': 'Build your own agents in Agent Studio',
    'starterFeature5': 'Up to 3 team seats',
    'starterFeature6': 'Contacts, CSV import & advanced analytics',

    'professionalFeature1': '3,500 call minutes / month',
    'professionalFeature2': 'Everything in Starter',
    'professionalFeature3': 'AI agent builder — describe it, we build it',
    'professionalFeature4': 'Up to 10 team seats',
    'professionalFeature5': 'Lower overage rate ($0.35/min)',
    'professionalFeature6': 'Up to 10 simultaneous calls',
    'professionalFeature7': 'Real-time analytics & 24/7 priority support',

    'enterpriseFeature1': 'Everything in Professional',
    'enterpriseFeature2': 'Custom call volume — from $0.20/min',
    'enterpriseFeature3': 'Unlimited team seats',
    'enterpriseFeature4': 'Dedicated account manager',
    'enterpriseFeature5': 'SLA guarantee & dedicated infrastructure',
    'enterpriseFeature6': 'Custom integrations & development',
    'enterpriseFeature7': 'Custom security review',
    'enterpriseFeature8': 'Team onboarding & training',
    
    // Dashboard
    'totalCalls': 'Total Calls',
    'avgHandleTime': 'Average Handle Time',
    'resolutionRate': 'Resolution Rate',
    'activeAgents': 'Active Agents',
    'callVolumeTrends': 'Call Volume Trends',
    'sentimentAnalysis': 'Sentiment Analysis',
    'peakHours': 'Peak Hours',
    'agentPerformance': 'Agent Performance',
    'inboundCalls': 'Inbound Calls',
    'outboundCalls': 'Outbound Calls',
    'positive': 'Positive',
    'neutral': 'Neutral',
    'negative': 'Negative',
    'lastDay': 'Last 24 Hours',
    'lastWeek': 'Last Week',
    'lastMonth': 'Last Month',
    'last3Months': 'Last 3 Months',
    'refresh': 'Refresh',
    
    // Call Management
    'queued': 'Queued',
    'completed': 'Completed',
    'scheduled': 'Scheduled',
    'callInProgress': 'Call in Progress',
    'waitTime': 'Wait Time',
    'mute': 'Mute',
    'unmute': 'Unmute',
    'addToContacts': 'Add to Contacts',
    'startCall': 'Start Call',
    'endCall': 'End Call',
    'reschedule': 'Reschedule',
    
    // Settings
    'settingsTitle': 'Settings',
    'settingsDesc': 'Manage your account and preferences',
    'profileSettings': 'Profile Settings',
    'callSettings': 'Call Settings',
    'notificationSettings': 'Notification Settings',
    'securitySettings': 'Security Settings',
    'name': 'Name',
    'email': 'Email',
    'autoAnswer': 'Auto Answer',
    'callRecording': 'Call Recording',
    'voiceLanguage': 'Voice Language',
    'emailNotifications': 'Email Notifications',
    'desktopNotifications': 'Desktop Notifications',
    'soundAlerts': 'Sound Alerts',
    'twoFactorAuth': 'Two-Factor Authentication',
    'sessionTimeout': 'Session Timeout',
    'settingsSaved': 'Settings saved successfully',
    'failedToSave': 'Failed to save settings',
    'fixErrorsBeforeSaving': 'Please fix the errors before saving',
    
    // Validation
    'invalidEmail': 'Invalid email address',
    'invalidPhone': 'Invalid phone number',
    'invalidName': 'Name is too short',
    'invalidTimeout': 'Invalid timeout value',
    
    // FAQ
    'faqTitle': 'Frequently Asked Questions',
    'faqQuestion1': 'How does the AI agent work?',
    'faqAnswer1': 'Our AI agents use advanced natural language processing to understand and respond to customer inquiries naturally.',
    'faqQuestion2': 'What languages are supported?',
    'faqAnswer2': 'We support multiple languages including English, French, Spanish, and more.',
    'faqQuestion3': 'Is my data secure?',
    'faqAnswer3': 'Yes, we use bank-grade encryption and comply with industry security standards.',
    'faqQuestion4': 'Can I customize the AI agents?',
    'faqAnswer4': 'Yes, you can customize the voice, language, and responses of your AI agents.',

    // Client Database
    'clientDatabase': 'Client Database',
    'clientDatabaseDesc': 'Manage your client information',
    'importCsv': 'Import CSV',
    'addNewClient': 'Add New Client',
    'searchClients': 'Search clients...',
    'firstName': 'First Name',
    'lastName': 'Last Name',
    'profession': 'Profession',
    'actions': 'Actions',
    'saveClient': 'Save Client',
    'clientImported': 'Clients imported successfully!',
    'invalidCsvFormat': 'Invalid CSV format. Please check your file.',

    // Inbound Calls
    'inboundCallsTitle': 'Inbound Calls',
    'inboundCallsDesc': 'Manage incoming calls and agent assignments',
    'selectAgent': 'Select Agent for Assignment',
    'assignAgent': 'Assign Agent',
    'agentInstructions': 'Agent Instructions',
    'enterInstructions': 'Enter instructions for the agent...',

    // Outbound Calls
    'outboundCallsTitle': 'Outbound Calls',
    'outboundCallsDesc': 'Schedule and manage outbound calls',
    'scheduleNewCall': 'Schedule New Call',
    'scheduledTime': 'Scheduled Time',
    'scheduleCall': 'Schedule Call',
    'followUpServiceRequest': 'Follow up on service request',
    'productDemo': 'Product demonstration',
    'followUpTranscript': 'Following up on previous service request...',
    'demoTranscript': 'Demonstrating product features...',

    // Contact Sales
    'contactSalesTitle': 'Contact Sales',
    'contactSalesDesc': 'Get in touch with our sales team',
    'fullName': 'Full Name',
    'workEmail': 'Work Email',
    'companyName': 'Company Name',
    'howCanWeHelp': 'How can we help?',
    'sendMessage': 'Send Message',
    'sending': 'Sending...',
    'thankYou': 'Thank You!',
    'salesTeamContact': 'Our sales team will contact you shortly',
    'returnToHomepage': 'Return to Homepage',

    // Latest Insights
    'latestInsights': 'Latest Insights',
    'latestInsightsDesc': 'Stay updated with the latest trends and best practices',
    'readMore': 'Read More',
    'readTime5Min': '5 min read',
    'readTime4Min': '4 min read',
    'readTime6Min': '6 min read',
    'categoryTechnology': 'Technology',
    'categoryInnovation': 'Innovation',
    'categorySecurity': 'Security',
    'articleAIRevolution': 'The AI Revolution in Customer Service',
    'articleAIRevolutionDesc': 'How artificial intelligence is transforming the call center industry',
    'articleBilingualSupport': 'Seamless Bilingual Support',
    'articleBilingualSupportDesc': 'Delivering exceptional customer service in multiple languages',
    'articleDataSecurity': 'Enterprise-Grade Security',
    'articleDataSecurityDesc': 'Keeping your customer data safe and compliant',

    // Ready to Transform
    'readyToTransform': 'Ready to Transform Your Call Center?',
    'startTrial': 'Start your free trial today and experience the future of customer service.',

    // Demo Section
    'demoTitle': 'Experience the Future of',
    'demoSubtitle': 'Customer Service',
    'demoDescription': 'Watch our AI agents in action as they handle real-world customer service scenarios with human-like understanding and efficiency.',
    'startFreeTrial': 'Start Free Trial',
    'demoAgentTitle': 'AI Agent Demo',
    'liveTranscript': 'Live Transcript',
    'previous': 'Previous',
    'next': 'Next',

    // Demo steps
    'demoStep1Title': 'Customer Inquiry',
    'demoStep1Desc': 'Watch our AI agent handle a customer inquiry about account services.',
    'demoStep2Title': 'Multilingual Support',
    'demoStep2Desc': 'See how our AI seamlessly switches between languages to assist diverse customers.',
    'demoStep3Title': 'Complex Problem Resolution',
    'demoStep3Desc': 'Experience how our AI handles complex customer issues with human-like understanding.',

    // Agents Management
    'agentsManagementTitle': 'Agents Management',
    'agentsManagementDesc': 'Manage your AI agents and their configurations',
    'addNewAgent': 'Add New Agent',
    'editAgent': 'Edit Agent',
    'createAgent': 'Create Agent',
    'saveChanges': 'Save Changes',
    'agentName': 'Agent Name',
    'llmModel': 'LLM Model',
    'voiceEn': 'English Voice',
    'voiceFr': 'French Voice',
    'phoneNumber': 'Phone Number',
    'purpose': 'Purpose',
    'cancel': 'Cancel',
    'active': 'Active',
    'inactive': 'Inactive',
    'confirmDeleteAgent': 'Are you sure you want to delete this agent?',

    // Login page
    'loginTitle': 'Sign in to your account',
    'loginOr': 'Or',
    'loginStartTrial': 'start your 14-day free trial',
    'loginEmailLabel': 'Email address',
    'loginPasswordLabel': 'Password',
    'loginRememberMe': 'Remember me',
    'loginForgotPassword': 'Forgot your password?',
    'loginSignIn': 'Sign in',
    'loginSigningIn': 'Signing in...',
    'loginNewToPlatform': 'New to our platform?',
    'loginCreateAccount': 'Create an account',
    'loginFailed': 'Failed to sign in',

    // Register page
    'registerTitle': 'Create your account',
    'registerSelectedPlan': 'Selected plan:',
    'registerUploadPhoto': 'Click to upload photo',
    'registerFullName': 'Full Name',
    'registerEmailLabel': 'Email address',
    'registerPhoneLabel': 'Phone number',
    'registerPhoneHint': 'We’ll text you a code to verify it. Include your country code.',
    'registerPasswordLabel': 'Password',
    'registerConfirmPassword': 'Confirm Password',
    'registerCreatingAccount': 'Creating account...',
    'registerCreateAccount': 'Create Account',
    'registerHaveAccount': 'Already have an account?',
    'registerSignIn': 'Sign in',
    'registerPasswordsNoMatch': 'Passwords do not match',
    'registerFailed': 'Failed to create account'
  },
  fr: {
    // App
    'appTitle': 'Call-AI',
    'supportAgent': 'Agent de Support',
    'search': 'Rechercher',
    'searchPlaceholder': 'Rechercher...',
    'notifications': 'Voir les notifications',
    
    // Navigation & Common
    'signIn': 'Connexion',
    'save': 'Enregistrer',
    'saving': 'Enregistrement...',
    'delete': 'Supprimer',
    'edit': 'Modifier',
    'confirm': 'Confirmer',
    
    // Hero Section
    'heroTitle': 'Transformez Votre Centre d\'Appels',
    'heroTitleHighlight': 'Avec l\'Intelligence Artificielle',
    'heroDesc': 'Révolutionnez le service client avec notre solution de centre d\'appels alimentée par l\'IA. Gérez plus d\'appels, réduisez les temps d\'attente et offrez des expériences exceptionnelles en plusieurs langues.',
    'getStartedButton': 'Commencer',
    'liveDemo': 'Voir la Démo',
    
    // Features Section
    'enterpriseFeatures': 'Fonctionnalités Entreprise',
    'featuresSubtitle': 'Tout ce dont vous avez besoin pour gérer un centre d\'appels moderne',
    'feature1Title': 'Agents IA',
    'feature1Desc': 'Agents virtuels intelligents qui comprennent le contexte et mènent des conversations naturelles',
    'feature2Title': 'Support Multilingue',
    'feature2Desc': 'Communication fluide en plusieurs langues avec traduction en temps réel',
    'feature3Title': 'Sécurité Entreprise',
    'feature3Desc': 'Cryptage de niveau bancaire et conformité aux normes de l\'industrie',
    'feature4Title': 'Analytique Avancée',
    'feature4Desc': 'Analyses approfondies des tendances d\'appels, du sentiment et des métriques de performance',
    
    // Pricing
    'pricingTitle': 'Tarification Simple et Transparente',
    'pricingDesc': 'Choisissez le forfait parfait pour votre entreprise',
    'monthlyBilling': 'Facturation Mensuelle',
    'annualBilling': 'Facturation Annuelle',
    'save20': 'Économisez 20%',
    'mo': 'mois',
    'yr': 'an',
    'custom': 'Sur Mesure',
    'mostPopular': 'Plus Populaire',
    'completePayment': 'Finaliser le Paiement',
    
    // Plans
    'freeTrial': 'Essai Gratuit',
    'freeTrialDesc': 'Essayez de vrais appels IA sur vos contacts',
    'starter': 'Débutant',
    'starterDesc': 'Pour les petites équipes qui commencent à prospecter',
    'professional': 'Professionnel',
    'professionalDesc': 'Pour les équipes qui appellent à grande échelle',
    'enterprise': 'Entreprise',
    'enterpriseDesc': 'Pour les organisations à volume sur mesure',
    'noCreditCard': 'Pas de carte de crédit requise',

    // Plan Features
    'freeTrialFeature1': '5 minutes d\'appels IA',
    'freeTrialFeature2': 'Appels test vers votre propre numéro vérifié',
    'freeTrialFeature3': 'Agents multilingues prêts à l\'emploi',
    'freeTrialFeature4': 'Enregistrements et transcriptions',
    'freeTrialFeature5': 'Essai de 14 jours — un seul utilisateur',

    'starterFeature1': '1 500 minutes d\'appels / mois',
    'starterFeature2': 'Appelez n\'importe quel numéro',
    'starterFeature3': 'Campagnes d\'appels en masse',
    'starterFeature4': 'Créez vos propres agents (Studio d\'agents)',
    'starterFeature5': 'Jusqu\'à 3 sièges d\'équipe',
    'starterFeature6': 'Contacts, import CSV et analytique avancée',

    'professionalFeature1': '3 500 minutes d\'appels / mois',
    'professionalFeature2': 'Tout du forfait Débutant',
    'professionalFeature3': 'Créateur d\'agent IA — décrivez-le, on le construit',
    'professionalFeature4': 'Jusqu\'à 10 sièges d\'équipe',
    'professionalFeature5': 'Dépassement réduit (0,35 $/min)',
    'professionalFeature6': 'Jusqu\'à 10 appels simultanés',
    'professionalFeature7': 'Analytique en temps réel et support 24/7',

    'enterpriseFeature1': 'Tout du forfait Professionnel',
    'enterpriseFeature2': 'Volume sur mesure — dès 0,20 $/min',
    'enterpriseFeature3': 'Sièges d\'équipe illimités',
    'enterpriseFeature4': 'Gestionnaire de compte dédié',
    'enterpriseFeature5': 'Garantie SLA et infrastructure dédiée',
    'enterpriseFeature6': 'Intégrations et développement sur mesure',
    'enterpriseFeature7': 'Revue de sécurité personnalisée',
    'enterpriseFeature8': 'Formation et intégration de l\'équipe',
    
    // Dashboard
    'totalCalls': 'Total des Appels',
    'avgHandleTime': 'Temps Moyen de Traitement',
    'resolutionRate': 'Taux de Résolution',
    'activeAgents': 'Agents Actifs',
    'callVolumeTrends': 'Tendances du Volume d\'Appels',
    'sentimentAnalysis': 'Analyse des Sentiments',
    'peakHours': 'Heures de Pointe',
    'agentPerformance': 'Performance des Agents',
    'inboundCalls': 'Appels Entrants',
    'outboundCalls': 'Appels Sortants',
    'positive': 'Positif',
    'neutral': 'Neutre',
    'negative': 'Négatif',
    'lastDay': 'Dernières 24 Heures',
    'lastWeek': 'Dernière Semaine',
    'lastMonth': 'Dernier Mois',
    'last3Months': 'Derniers 3 Mois',
    'refresh': 'Actualiser',
    
    // Call Management
    'queued': 'En Attente',
    'completed': 'Terminé',
    'scheduled': 'Planifié',
    'callInProgress': 'Appel en Cours',
    'waitTime': 'Temps d\'Attente',
    'mute': 'Muet',
    'unmute': 'Activer le Son',
    'addToContacts': 'Ajouter aux Contacts',
    'startCall': 'Démarrer l\'Appel',
    'endCall': 'Terminer l\'Appel',
    'reschedule': 'Replanifier',
    
    // Settings
    'settingsTitle': 'Paramètres',
    'settingsDesc': 'Gérez votre compte et vos préférences',
    'profileSettings': 'Paramètres du Profil',
    'callSettings': 'Paramètres d\'Appel',
    'notificationSettings': 'Paramètres de Notification',
    'securitySettings': 'Paramètres de Sécurité',
    'name': 'Nom',
    'email': 'Email',
    'autoAnswer': 'Réponse Automatique',
    'callRecording': 'Enregistrement d\'Appel',
    'voiceLanguage': 'Langue de la Voix',
    'emailNotifications': 'Notifications par Email',
    'desktopNotifications': 'Notifications Bureau',
    'soundAlerts': 'Alertes Sonores',
    'twoFactorAuth': 'Authentification à Deux Facteurs',
    'sessionTimeout': 'Délai d\'Expiration de Session',
    'settingsSaved': 'Paramètres enregistrés avec succès',
    'failedToSave': 'Échec de l\'enregistrement des paramètres',
    'fixErrorsBeforeSaving': 'Veuillez corriger les erreurs avant d\'enregistrer',
    
    // Validation
    'invalidEmail': 'Adresse email invalide',
    'invalidPhone': 'Numéro de téléphone invalide',
    'invalidName': 'Nom trop court',
    'invalidTimeout': 'Valeur de délai invalide',
    
    // FAQ
    'faqTitle': 'Questions Fréquentes',
    'faqQuestion1': 'Comment fonctionne l\'agent IA ?',
    'faqAnswer1': 'Nos agents IA utilisent le traitement du langage naturel avancé pour comprendre et répondre aux demandes des clients naturellement.',
    'faqQuestion2': 'Quelles langues sont prises en charge ?',
    'faqAnswer2': 'Nous prenons en charge plusieurs langues dont l\'anglais, le français, l\'espagnol et plus encore.',
    'faqQuestion3': 'Mes données sont-elles sécurisées ?',
    'faqAnswer3': 'Oui, nous utilisons un cryptage de niveau bancaire et respectons les normes de sécurité de l\'industrie.',
    'faqQuestion4': 'Puis-je personnaliser les agents IA ?',
    'faqAnswer4': 'Oui, vous pouvez personnaliser la voix, la langue et les réponses de vos agents IA.',

    // Client Database
    'clientDatabase': 'Base de Données Clients',
    'clientDatabaseDesc': 'Gérez vos informations clients',
    'importCsv': 'Importer CSV',
    'addNewClient': 'Ajouter un Client',
    'searchClients': 'Rechercher des clients...',
    'firstName': 'Prénom',
    'lastName': 'Nom',
    'profession': 'Profession',
    'actions': 'Actions',
    'saveClient': 'Enregistrer le Client',
    'clientImported': 'Clients importés avec succès !',
    'invalidCsvFormat': 'Format CSV invalide. Veuillez vérifier votre fichier.',

    // Inbound Calls
    'inboundCallsTitle': 'Appels Entrants',
    'inboundCallsDesc': 'Gérez les appels entrants et les affectations d\'agents',
    'selectAgent': 'Sélectionner un Agent pour l\'Affectation',
    'assignAgent': 'Affecter l\'Agent',
    'agentInstructions': 'Instructions pour l\'Agent',
    'enterInstructions': 'Entrez les instructions pour l\'agent...',

    // Outbound Calls
    'outboundCallsTitle': 'Appels Sortants',
    'outboundCallsDesc': 'Planifiez et gérez les appels sortants',
    'scheduleNewCall': 'Planifier un Nouvel Appel',
    'scheduledTime': 'Heure Planifiée',
    'scheduleCall': 'Planifier l\'Appel',
    'followUpServiceRequest': 'Suivi de la demande de service',
    'productDemo': 'Démonstration de produit',
    'followUpTranscript': 'Suivi de la demande de service précédente...',
    'demoTranscript': 'Démonstration des fonctionnalités du produit...',

    // Contact Sales
    'contactSalesTitle': 'Contacter les Ventes',
    'contactSalesDesc': 'Prenez contact avec notre équipe commerciale',
    'fullName': 'Nom Complet',
    'workEmail': 'Email Professionnel',
    'companyName': 'Nom de l\'Entreprise',
    'howCanWeHelp': 'Comment pouvons-nous vous aider ?',
    'sendMessage': 'Envoyer le Message',
    'sending': 'Envoi en cours...',
    'thankYou': 'Merci !',
    'salesTeamContact': 'Notre équipe commerciale vous contactera bientôt',
    'returnToHomepage': 'Retour à l\'Accueil',

    // Latest Insights
    'latestInsights': 'Dernières Actualités',
    'latestInsightsDesc': 'Restez informé des dernières tendances et meilleures pratiques',
    'readMore': 'Lire Plus',
    'readTime5Min': '5 min de lecture',
    'readTime4Min': '4 min de lecture',
    'readTime6Min': '6 min de lecture',
    'categoryTechnology': 'Technologie',
    'categoryInnovation': 'Innovation',
    'categorySecurity': 'Sécurité',
    'articleAIRevolution': 'La Révolution IA dans le Service Client',
    'articleAIRevolutionDesc': 'Comment l\'intelligence artificielle transforme l\'industrie des centres d\'appels',
    'articleBilingualSupport': 'Support Bilingue Transparent',
    'articleBilingualSupportDesc': 'Offrir un service client exceptionnel en plusieurs langues',
    'articleDataSecurity': 'Sécurité de Niveau Entreprise',
    'articleDataSecurityDesc': 'Protéger vos données clients en toute conformité',

    // Ready to Transform
    'readyToTransform': 'Prêt à Transformer Votre Centre d\'Appels ?',
    'startTrial': 'Commencez votre essai gratuit aujourd\'hui et découvrez l\'avenir du service client.',

    // Demo Section
    'demoTitle': 'Découvrez le Futur du',
    'demoSubtitle': 'Service Client',
    'demoDescription': 'Regardez nos agents IA en action alors qu\'ils gèrent des scénarios de service client réels avec une compréhension humaine et efficacité.',
    'startFreeTrial': 'Commencer l\'essai gratuit',
    'demoAgentTitle': 'Démonstration Agent IA',
    'liveTranscript': 'Transcription en Direct',
    'previous': 'Précédent',
    'next': 'Suivant',

    // Demo steps
    'demoStep1Title': 'Demande Client',
    'demoStep1Desc': 'Observez notre agent IA gérer une demande client concernant les services de compte.',
    'demoStep2Title': 'Support Multilingue',
    'demoStep2Desc': 'Découvrez comment notre IA passe facilement d\'une langue à l\'autre pour aider des clients diversifiés.',
    'demoStep3Title': 'Résolution de Problèmes Complexes',
    'demoStep3Desc': 'Découvrez comment notre IA gère des problèmes clients complexes avec une compréhension humaine.',

    // Agents Management
    'agentsManagementTitle': 'Gestion des Agents',
    'agentsManagementDesc': 'Gérez vos agents IA et leurs configurations',
    'addNewAgent': 'Ajouter un Agent',
    'editAgent': 'Modifier l\'Agent',
    'createAgent': 'Créer l\'Agent',
    'saveChanges': 'Enregistrer les Modifications',
    'agentName': 'Nom de l\'Agent',
    'llmModel': 'Modèle LLM',
    'voiceEn': 'Voix Anglaise',
    'voiceFr': 'Voix Française',
    'phoneNumber': 'Numéro de Téléphone',
    'purpose': 'Objectif',
    'cancel': 'Annuler',
    'active': 'Actif',
    'inactive': 'Inactif',
    'confirmDeleteAgent': 'Êtes-vous sûr de vouloir supprimer cet agent ?',

    // Login page
    'loginTitle': 'Connectez-vous à votre compte',
    'loginOr': 'Ou',
    'loginStartTrial': 'démarrez votre essai gratuit de 14 jours',
    'loginEmailLabel': 'Adresse e-mail',
    'loginPasswordLabel': 'Mot de passe',
    'loginRememberMe': 'Se souvenir de moi',
    'loginForgotPassword': 'Mot de passe oublié ?',
    'loginSignIn': 'Se connecter',
    'loginSigningIn': 'Connexion...',
    'loginNewToPlatform': 'Nouveau sur notre plateforme ?',
    'loginCreateAccount': 'Créer un compte',
    'loginFailed': 'Échec de la connexion',

    // Register page
    'registerTitle': 'Créez votre compte',
    'registerSelectedPlan': 'Forfait sélectionné :',
    'registerUploadPhoto': 'Cliquez pour téléverser une photo',
    'registerFullName': 'Nom complet',
    'registerEmailLabel': 'Adresse e-mail',
    'registerPhoneLabel': 'Numéro de téléphone',
    'registerPhoneHint': 'Nous vous enverrons un code par SMS pour le vérifier. Incluez votre indicatif de pays.',
    'registerPasswordLabel': 'Mot de passe',
    'registerConfirmPassword': 'Confirmez le mot de passe',
    'registerCreatingAccount': 'Création du compte...',
    'registerCreateAccount': 'Créer un compte',
    'registerHaveAccount': 'Vous avez déjà un compte ?',
    'registerSignIn': 'Se connecter',
    'registerPasswordsNoMatch': 'Les mots de passe ne correspondent pas',
    'registerFailed': 'Échec de la création du compte'
  }
};

const LanguageContext = createContext<LanguageContextType>({
  language: 'fr',
  setLanguage: () => {},
  t: () => '',
});

export const useLanguage = () => useContext(LanguageContext);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Persisted so the choice survives reloads (also editable in Settings).
  const [language, setLanguageState] = useState<Language>(() => {
    // A ?lang=en link opens the site in that language and keeps it.
    const asked = new URLSearchParams(window.location.search).get('lang');
    if (asked === 'en' || asked === 'fr') {
      localStorage.setItem('language', asked);
      return asked;
    }
    const stored = localStorage.getItem('language');
    if (stored === 'en' || stored === 'fr') return stored;
    // First visit: follow the browser, English for everyone who isn't French-speaking.
    return navigator.language?.toLowerCase().startsWith('fr') ? 'fr' : 'en';
  });

  const setLanguage = (lang: Language) => {
    localStorage.setItem('language', lang);
    setLanguageState(lang);
  };

  const t = (key: string): string => {
    return translations[language][key as keyof typeof translations['en']] || key;
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
};
