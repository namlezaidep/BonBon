import type {NextConfig} from 'next';

// Content-Security-Policy is per request and set in proxy.ts.
const securityHeaders=[
 {key:'X-Frame-Options',value:'DENY'},
 {key:'X-Content-Type-Options',value:'nosniff'},
 {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
 {key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=()'},
];
const config:NextConfig={
 transpilePackages:['@bonbon/shared'],
 poweredByHeader:false,
 headers:async()=>[{source:'/:path*',headers:securityHeaders}],
};
export default config;
