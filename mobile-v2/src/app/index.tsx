import React from 'react';
import { ActivityIndicator, View } from 'react-native';

export default function IndexRedirect() {
  return (
    <View className="flex-1 bg-cove-ivory items-center justify-center">
      <ActivityIndicator size="large" color="#5C4752" />
    </View>
  );
}
