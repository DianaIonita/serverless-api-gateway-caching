'use strict';

const sdkClients = {
  APIGateway: () => require('@aws-sdk/client-api-gateway').APIGateway,
  CloudFormation: () => require('@aws-sdk/client-cloudformation').CloudFormation,
};

const awsRequest = async (provider, service, method, params, { region, legacyArgs = [{ region }] }) => {
  if (typeof provider.request === 'function') {
    try {
      return await provider.request(service, method, params, ...legacyArgs);
    } catch (error) {
      // OSLS v4 retains a request method that throws before sending anything to AWS.
      if (error.code !== 'AWS_SDK_V2_SURFACE_REMOVED' || typeof provider.getAwsSdkV3Config !== 'function') {
        throw error;
      }
    }
  }

  const Client = sdkClients[service]();
  const client = new Client(await provider.getAwsSdkV3Config({ region }));
  return client[method](params);
};

module.exports = awsRequest;
